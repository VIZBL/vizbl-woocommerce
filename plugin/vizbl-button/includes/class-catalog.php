<?php
defined( 'ABSPATH' ) || exit;
// phpcs:disable WordPress.DB.DirectDatabaseQuery -- Vizbl Button keeps its own tables (buttons, connections, events, clicks); post meta and options are read by prefix.

/**
 * WooCommerce products in the normalized shape of spec 7 (the same JSON Cloud returns).
 * Categories are collections; a simple product has one variant whose id is the product id
 * (that is the id WooCommerce adds to the cart). Merchant fields: public post meta as
 * "meta.<key>", attributes as "attr.<slug>" — never returned by the Connections API.
 */
class Vizbl_Button_Catalog {

	public static function normalize( $product, $with_fields = false ) {
		if ( ! $product instanceof WC_Product ) {
			return null;
		}
		$terms = function ( $taxonomy ) use ( $product ) {
			$t = get_the_terms( $product->get_id(), $taxonomy );
			return is_array( $t ) ? array_values( array_map( function ( $x ) { return html_entity_decode( $x->name ); }, $t ) ) : array();
		};
		$options  = array();
		$variants = array();
		if ( $product->is_type( 'variable' ) ) {
			foreach ( $product->get_attributes() as $attr ) {
				if ( $attr->get_variation() ) {
					$options[] = wc_attribute_label( $attr->get_name(), $product );
				}
			}
			foreach ( $product->get_children() as $vid ) {
				$v = wc_get_product( $vid );
				if ( ! $v ) {
					continue;
				}
				$opt = array();
				foreach ( $v->get_attributes() as $name => $value ) {
					$label = wc_attribute_label( $name, $product );
					$term  = taxonomy_exists( $name ) ? get_term_by( 'slug', $value, $name ) : null;
					$opt[ $label ] = $term ? $term->name : $value;
				}
				$variants[] = self::variant( $v, $opt, implode( ' / ', array_values( $opt ) ) );
			}
		} else {
			$variants[] = self::variant( $product, array(), 'Default' );
		}
		$image = wp_get_attachment_image_url( $product->get_image_id(), 'large' );
		$out   = array(
			'id'          => (string) $product->get_id(),
			'title'       => html_entity_decode( $product->get_name() ),
			'handle'      => $product->get_slug(),
			'url'         => get_permalink( $product->get_id() ),
			'type'        => $product->get_type(),
			'tags'        => $terms( 'product_tag' ),
			'collections' => $terms( 'product_cat' ),
			'images'      => $image ? array( array( 'url' => $image ) ) : array(),
			'options'     => $options,
			'variants'    => $variants,
			'updated_at'  => $product->get_date_modified() ? $product->get_date_modified()->format( DATE_ATOM ) : null,
		);
		if ( $with_fields ) {
			$out['fields'] = self::fields( $product );
		}
		return $out;
	}

	private static function variant( $v, $options, $title ) {
		$image = wp_get_attachment_image_url( $v->get_image_id(), 'large' );
		return array(
			'id'      => (string) $v->get_id(),
			'sku'     => $v->get_sku() ? $v->get_sku() : null,
			'title'   => $title,
			'options' => (object) $options,
			'price'   => '' === $v->get_price() ? null : $v->get_price(),
			'image'   => $image ? $image : null,
		);
	}

	/** Merchant fields: public post meta and attributes, as text. */
	public static function fields( $product ) {
		$out = array();
		foreach ( get_post_meta( $product->get_id() ) as $key => $values ) {
			if ( '_' === $key[0] || ! preg_match( '/^[a-z0-9_-]{1,64}$/i', $key ) ) {
				continue;
			}
			$v = maybe_unserialize( $values[0] );
			if ( is_scalar( $v ) && '' !== (string) $v ) {
				$out[ 'meta.' . strtolower( $key ) ] = (string) $v;
			}
		}
		foreach ( $product->get_attributes() as $name => $attr ) {
			$slug = sanitize_title( wc_attribute_label( $name, $product ) );
			// A variation lists its attributes as name => chosen value, not as attribute objects.
			if ( ! is_object( $attr ) ) {
				if ( $slug && '' !== (string) $attr ) {
					$out[ 'attr.' . substr( $slug, 0, 64 ) ] = (string) $attr;
				}
				continue;
			}
			$vals = $attr->is_taxonomy() ? wc_get_product_terms( $product->get_id(), $name, array( 'fields' => 'names' ) ) : $attr->get_options();
			if ( $slug && $vals ) {
				$out[ 'attr.' . substr( $slug, 0, 64 ) ] = implode( ', ', $vals );
			}
		}
		return $out;
	}

	/** Keyset pagination by id, like Cloud. The cursor is opaque to callers. */
	public static function page( $cursor, $limit, $since = null ) {
		global $wpdb;
		$limit = max( 1, min( 100, (int) $limit ) );
		$after = $cursor ? (int) base64_decode( $cursor ) : 0; // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_decode
		$sql   = "SELECT ID FROM {$wpdb->posts} WHERE post_type = 'product' AND post_status = 'publish' AND ID > %d";
		$args  = array( $after );
		if ( $since ) {
			$sql   .= ' AND post_modified_gmt >= %s';
			$args[] = gmdate( 'Y-m-d H:i:s', $since );
		}
		$sql   .= ' ORDER BY ID ASC LIMIT %d';
		$args[] = $limit + 1;
		$ids    = $wpdb->get_col( $wpdb->prepare( $sql, $args ) ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared -- $sql is built above from literals only.
		$more   = count( $ids ) > $limit;
		$ids    = array_slice( $ids, 0, $limit );
		$items  = array_values( array_filter( array_map( function ( $id ) { return self::normalize( wc_get_product( $id ) ); }, $ids ) ) );
		return array(
			'items' => $items,
			'next'  => $more ? base64_encode( (string) end( $ids ) ) : null, // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_encode
		);
	}

	public static function get( $id, $with_fields = false ) {
		$p = wc_get_product( (int) $id );
		if ( ! $p || 'product' !== get_post_type( $p->get_id() ) || 'publish' !== $p->get_status() ) {
			return null;
		}
		return self::normalize( $p, $with_fields );
	}

	/** Does a variant id exist (a variation, or a simple product standing for its only variant)? Returns its product id. */
	public static function variant_product( $id ) {
		$post = get_post( (int) $id );
		if ( ! $post ) {
			return null;
		}
		if ( 'product_variation' === $post->post_type ) {
			return (string) $post->post_parent;
		}
		if ( 'product' === $post->post_type ) {
			$p = wc_get_product( $post->ID );
			return $p && ! $p->is_type( 'variable' ) ? (string) $post->ID : null;
		}
		return null;
	}
}
