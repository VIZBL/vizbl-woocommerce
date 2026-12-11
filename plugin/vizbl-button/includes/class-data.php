<?php
defined( 'ABSPATH' ) || exit;
// phpcs:disable WordPress.DB.DirectDatabaseQuery -- Vizbl Button keeps its own tables (buttons, connections, events, clicks); post meta and options are read by prefix.

/**
 * Values written by connected services. Products and variations: post meta
 * "_vizbl_button_{ns}.{key}" = {"v": value, "p": public}. Shop: option "vizbl_button_data_{ns}.{key}".
 * Same rules as Cloud's putData: declared keys only, the declared owner, the declared type,
 * an existing product or variant; valid items are written, invalid ones reported by index.
 */
class Vizbl_Button_Data {
	const MAX_ITEMS = 250;

	private static function meta_key( $ns, $key ) {
		return '_vizbl_button_' . $ns . '.' . $key;
	}

	private static function check_value( $decl, $v ) {
		switch ( isset( $decl['type'] ) ? $decl['type'] : 'string' ) {
			case 'string':
				return is_string( $v ) && strlen( $v ) <= 2048 ? null : 'value must be a string up to 2048 chars';
			case 'url':
				return is_string( $v ) && preg_match( '#^https://\S+$#', $v ) && strlen( $v ) <= 2048 ? null : 'value must be an https URL';
			case 'number':
				return ( is_int( $v ) || is_float( $v ) ) && is_finite( $v ) ? null : 'value must be a finite number';
			case 'boolean':
				return is_bool( $v ) ? null : 'value must be a boolean';
		}
		return 'unknown type';
	}

	public static function put( $conn, $items ) {
		if ( ! in_array( 'data:write', $conn['scopes'], true ) ) {
			throw Vizbl_Button_Error::invalid( 'connection has no data:write scope' );
		}
		$decls = array();
		foreach ( $conn['declared_keys'] as $d ) {
			$decls[ $d['namespace'] . '.' . $d['key'] ] = $d;
		}
		$errors  = array();
		$written = 0;
		foreach ( array_values( $items ) as $i => $item ) {
			$ns  = isset( $item['namespace'] ) ? $item['namespace'] : '';
			$key = isset( $item['key'] ) ? $item['key'] : '';
			$d   = isset( $decls[ "$ns.$key" ] ) ? $decls[ "$ns.$key" ] : null;
			if ( ! $d ) {
				$errors[] = array( 'index' => $i, 'error' => "$ns.$key is not declared by this connection" );
				continue;
			}
			$owner = isset( $item['owner'] ) ? $item['owner'] : '';
			if ( $d['owner'] !== $owner ) {
				$errors[] = array( 'index' => $i, 'error' => "$ns.$key belongs to {$d['owner']}, not $owner" );
				continue;
			}
			$owner_id = 'shop' === $owner ? '' : (string) ( isset( $item['owner_id'] ) ? $item['owner_id'] : '' );
			if ( 'shop' !== $owner && '' === $owner_id ) {
				$errors[] = array( 'index' => $i, 'error' => 'owner_id is required' );
				continue;
			}
			$bad = self::check_value( $d, isset( $item['value'] ) ? $item['value'] : null );
			if ( $bad ) {
				$errors[] = array( 'index' => $i, 'error' => $bad );
				continue;
			}
			if ( 'product' === $owner && ! Vizbl_Button_Catalog::get( $owner_id ) ) {
				$errors[] = array( 'index' => $i, 'error' => "product $owner_id not found" );
				continue;
			}
			if ( 'variant' === $owner && ! Vizbl_Button_Catalog::variant_product( $owner_id ) ) {
				$errors[] = array( 'index' => $i, 'error' => "variant $owner_id not found" );
				continue;
			}
			// "o": the owner, because a simple product is also its own only variant.
			$stored = array( 'v' => $item['value'], 'p' => ! empty( $d['public'] ), 'o' => $owner );
			if ( 'shop' === $owner ) {
				update_option( 'vizbl_button_data_' . $ns . '.' . $key, $stored, 'no' );
			} else {
				update_post_meta( (int) $owner_id, self::meta_key( $ns, $key ), wp_slash( $stored ) );
			}
			$written++;
		}
		return array( 'written' => $written, 'errors' => $errors );
	}

	public static function delete( $conn, $items ) {
		$own = self::namespaces( $conn );
		$n   = 0;
		foreach ( array_slice( array_values( $items ), 0, self::MAX_ITEMS ) as $it ) {
			$ns = isset( $it['namespace'] ) ? $it['namespace'] : '';
			if ( ! in_array( $ns, $own, true ) ) {
				continue;
			}
			$key = isset( $it['key'] ) ? $it['key'] : '';
			if ( 'shop' === ( isset( $it['owner'] ) ? $it['owner'] : '' ) ) {
				$n += delete_option( 'vizbl_button_data_' . $ns . '.' . $key ) ? 1 : 0;
			} else {
				$n += delete_post_meta( (int) ( isset( $it['owner_id'] ) ? $it['owner_id'] : 0 ), self::meta_key( $ns, $key ) ) ? 1 : 0;
			}
		}
		return $n;
	}

	private static function namespaces( $conn ) {
		return array_values( array_unique( array_map( function ( $d ) { return $d['namespace']; }, $conn['declared_keys'] ) ) );
	}

	/** GET /data: values in this connection's namespaces. */
	public static function list_values( $conn, $owner = null, $owner_id = null, $namespace = null ) {
		global $wpdb;
		$out = array();
		foreach ( self::namespaces( $conn ) as $ns ) {
			if ( $namespace && $namespace !== $ns ) {
				continue;
			}
			if ( ! $owner || 'shop' === $owner ) {
				$rows = $wpdb->get_results( $wpdb->prepare( "SELECT option_name, option_value FROM {$wpdb->options} WHERE option_name LIKE %s", $wpdb->esc_like( 'vizbl_button_data_' . $ns . '.' ) . '%' ) );
				foreach ( $rows as $r ) {
					$v     = maybe_unserialize( $r->option_value );
					$out[] = array( 'owner' => 'shop', 'owner_id' => '', 'namespace' => $ns, 'key' => substr( $r->option_name, strlen( 'vizbl_button_data_' . $ns . '.' ) ), 'value' => $v['v'] );
				}
			}
			if ( 'shop' === $owner ) {
				continue;
			}
			$rows = $wpdb->get_results( $wpdb->prepare( "SELECT m.post_id, m.meta_key, m.meta_value, p.post_type FROM {$wpdb->postmeta} m JOIN {$wpdb->posts} p ON p.ID = m.post_id WHERE m.meta_key LIKE %s ORDER BY m.post_id LIMIT 1000", $wpdb->esc_like( self::meta_key( $ns, '' ) ) . '%' ) );
			foreach ( $rows as $r ) {
				$v = maybe_unserialize( $r->meta_value );
				$o = 'product_variation' === $r->post_type || ( is_array( $v ) && isset( $v['o'] ) && 'variant' === $v['o'] ) ? 'variant' : 'product';
				if ( ( $owner && $owner !== $o ) || ( $owner_id && (string) $r->post_id !== (string) $owner_id ) ) {
					continue;
				}
				$out[] = array( 'owner' => $o, 'owner_id' => (string) $r->post_id, 'namespace' => $ns, 'key' => substr( $r->meta_key, strlen( self::meta_key( $ns, '' ) ) ), 'value' => $v['v'] );
			}
		}
		return $out;
	}

	public static function clear_connection( $conn ) {
		global $wpdb;
		foreach ( self::namespaces( $conn ) as $ns ) {
			$wpdb->query( $wpdb->prepare( "DELETE FROM {$wpdb->postmeta} WHERE meta_key LIKE %s", $wpdb->esc_like( self::meta_key( $ns, '' ) ) . '%' ) );
			$wpdb->query( $wpdb->prepare( "DELETE FROM {$wpdb->options} WHERE option_name LIKE %s", $wpdb->esc_like( 'vizbl_button_data_' . $ns . '.' ) . '%' ) );
		}
	}

	/** Public values for one product page (shop, product, its variants). */
	public static function public_for_product( $product_id, $variant_ids ) {
		global $wpdb;
		/** Public values on one post, split by the owner they were written for. */
		$read = function ( $post_id ) use ( $wpdb ) {
			$vals = array( 'product' => array(), 'variant' => array() );
			$rows = $wpdb->get_results( $wpdb->prepare( "SELECT meta_key, meta_value FROM {$wpdb->postmeta} WHERE post_id = %d AND meta_key LIKE %s", $post_id, $wpdb->esc_like( '_vizbl_button_' ) . '%' ) );
			foreach ( $rows as $r ) {
				$v = maybe_unserialize( $r->meta_value );
				if ( is_array( $v ) && ! empty( $v['p'] ) ) {
					$vals[ isset( $v['o'] ) && 'variant' === $v['o'] ? 'variant' : 'product' ][ substr( $r->meta_key, strlen( '_vizbl_button_' ) ) ] = $v['v'];
				}
			}
			return $vals;
		};
		$shop = array();
		$rows = $wpdb->get_results( $wpdb->prepare( "SELECT option_name, option_value FROM {$wpdb->options} WHERE option_name LIKE %s", $wpdb->esc_like( 'vizbl_button_data_' ) . '%' ) );
		foreach ( $rows as $r ) {
			$v = maybe_unserialize( $r->option_value );
			if ( is_array( $v ) && ! empty( $v['p'] ) ) {
				$shop[ substr( $r->option_name, strlen( 'vizbl_button_data_' ) ) ] = $v['v'];
			}
		}
		$own      = $read( (int) $product_id );
		$product  = $own['product'];
		$variants = array();
		foreach ( $variant_ids as $vid ) {
			// A simple product's only variant is the product itself.
			$vals = (string) $vid === (string) $product_id ? $own['variant'] : array_merge( ...array_values( $read( (int) $vid ) ) );
			if ( $vals ) {
				$variants[ (string) $vid ] = (object) $vals;
			}
		}
		return array( 'shop' => (object) $shop, 'product' => (object) $product, 'variants' => (object) $variants );
	}
}
