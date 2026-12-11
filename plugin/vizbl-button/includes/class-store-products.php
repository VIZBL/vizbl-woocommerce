<?php
defined( 'ABSPATH' ) || exit;

/**
 * The store's products as the Vizbl backend knows them, with their links to Vizbl objects (VZ-2300),
 * as packages/cloud/src/vizbl-store-products.ts does it for the hosted platforms. Vizbl keeps the
 * links; the plugin shows them and passes the merchant's changes on, with the store key:
 *   GET   /developer-api/store-products            a page of products with their links
 *   PATCH /developer-api/store-product-links/:id   switch a link off, or back on
 *   PUT   /developer-api/store-product-links       link a product to an object by hand
 *   GET   /developer-api/objects                   the account's 3D objects: the names on Products and the picker (VZ-2622)
 */
class Vizbl_Button_Store_Products {
	const PAGE_SIZE    = 50;
	const KINDS        = array( 'core-ar', 'rugs', 'flooring', 'wallart', 'ai-try-on' );
	/** The kinds a link is made for by choosing an object; the others are made from the product's own picture. */
	const OBJECT_KINDS = array( 'core-ar', 'rugs', 'flooring' );
	const STATES       = array( 'all', 'unlinked', 'linked', 'preparing', 'needs_review', 'disabled' );
	const PRODUCTS     = '/developer-api/store-products';
	const LINKS        = '/developer-api/store-product-links';
	const OBJECTS      = '/developer-api/objects';

	/** A call Vizbl answered; a refusal becomes the same HTTP answer Cloud gives. */
	private static function ask( $what, $method, $path, $body = null ) {
		$answer = Vizbl_Button_Store_Connection::as_store( $method, $path, $body );
		$status = $answer['status'];
		if ( $status >= 200 && $status < 300 ) {
			return $answer['body'];
		}
		$message = isset( $answer['body']['message'] ) && is_string( $answer['body']['message'] ) ? $answer['body']['message'] : 'HTTP ' . $status;
		if ( 404 === $status ) {
			throw Vizbl_Button_Error::not_found( "$what: not found in Vizbl" ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped
		}
		if ( 403 === $status ) {
			throw Vizbl_Button_Error::invalid( "$what: the Vizbl key of this store may not do that" ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped
		}
		if ( 0 === $status || $status >= 500 ) {
			throw new Vizbl_Button_Error( 'unavailable', 'Vizbl cannot be reached right now. Try again in a minute.', 503 );
		}
		throw Vizbl_Button_Error::invalid( "$what: $message" ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped
	}

	private static function nullable( $from, $field ) {
		return isset( $from[ $field ] ) && is_scalar( $from[ $field ] ) ? (string) $from[ $field ] : null;
	}

	private static function link( $link ) {
		if ( ! is_array( $link ) || empty( $link['id'] ) || ! in_array( self::nullable( $link, 'product_kind' ), self::KINDS, true ) ) {
			throw new Vizbl_Button_Error( 'unavailable', 'Vizbl answered the link in a form the plugin does not know.', 503 );
		}
		return array(
			'id'          => (string) $link['id'],
			'kind'        => $link['product_kind'],
			'status'      => self::nullable( $link, 'status' ),
			'tinuuid'     => self::nullable( $link, 'tinuuid' ),
			'variant_hid' => self::nullable( $link, 'variant_hid' ),
		);
	}

	/** The links the screens show: every kind but wall art, which only while the site offers it (VZ-2518). */
	private static function shown_links( $links ) {
		return array_values(
			array_filter(
				$links,
				function ( $link ) {
					return Vizbl_Button_Vizbl::WALLART !== $link['kind'] || Vizbl_Button_Vizbl::wallart_enabled();
				}
			)
		);
	}

	/** One page; `total` counts every product the filter takes. */
	private static function page( $state, $kind, $search, $page, $limit ) {
		$query = array( 'page' => $page, 'limit' => $limit, 'link_state' => $state );
		if ( null !== $kind ) {
			$query['product_kind'] = $kind;
		}
		if ( null !== $search && '' !== $search ) {
			$query['search'] = $search;
		}
		$body = self::ask( 'Vizbl products', 'GET', self::PRODUCTS . '?' . http_build_query( $query ) );
		if ( ! isset( $body['items'], $body['count'] ) || ! is_array( $body['items'] ) ) {
			throw new Vizbl_Button_Error( 'unavailable', 'Vizbl answered the product list in a form the plugin does not know.', 503 );
		}
		$items = array();
		foreach ( $body['items'] as $row ) {
			$items[] = array(
				'id'         => (string) $row['id'],
				'product_id' => self::nullable( $row, 'external_product_id' ),
				'variant_id' => self::nullable( $row, 'external_variant_id' ),
				'sku'        => self::nullable( $row, 'sku' ),
				'title'      => self::nullable( $row, 'title' ),
				'url'        => self::nullable( $row, 'url' ),
				'image'      => self::nullable( $row, 'image_url' ),
				'links'      => self::shown_links( array_map( array( __CLASS__, 'link' ), isset( $row['links'] ) && is_array( $row['links'] ) ? $row['links'] : array() ) ),
			);
		}
		return array( 'items' => $items, 'total' => (int) $body['count'] );
	}

	public static function listing( $state, $kind, $search, $page ) {
		$state = null === $state || '' === $state ? 'all' : $state;
		if ( ! in_array( $state, self::STATES, true ) ) {
			throw Vizbl_Button_Error::invalid( esc_html( 'state must be one of ' . implode( ', ', self::STATES ) ) );
		}
		if ( null !== $kind && '' !== $kind && ! in_array( $kind, self::KINDS, true ) ) {
			throw Vizbl_Button_Error::invalid( esc_html( 'kind must be one of ' . implode( ', ', self::KINDS ) ) );
		}
		$page = max( 1, (int) $page );
		$read = self::page( $state, '' === $kind ? null : $kind, is_string( $search ) ? trim( $search ) : null, $page, self::PAGE_SIZE );
		return array( 'items' => $read['items'], 'total' => $read['total'], 'page' => $page, 'pages' => max( 1, (int) ceil( $read['total'] / self::PAGE_SIZE ) ) );
	}

	/**
	 * VZ-2622: one page of the account's 3D objects, as packages/cloud/src/vizbl-connect.ts listVizblObjects
	 * answers the hosted platforms. Products names the model a link holds from it, and the link dialog picks
	 * from it; without it every row said "Model names didn't load" and no model could be chosen.
	 */
	public static function objects( $search, $page, $product_type ) {
		$query = array( 'page' => max( 1, (int) $page ) );
		if ( is_string( $search ) && '' !== trim( $search ) ) {
			$query['search'] = trim( $search );
		}
		if ( is_string( $product_type ) && '' !== $product_type ) {
			$query['productType'] = $product_type;
		}
		$body = self::ask( 'Vizbl objects', 'GET', self::OBJECTS . '?' . http_build_query( $query ) );
		if ( ! is_array( $body ) || ! isset( $body['items'] ) || ! is_array( $body['items'] ) ) {
			throw new Vizbl_Button_Error( 'unavailable', 'Vizbl answered the object list in a form the plugin does not know.', 503 );
		}
		$items = array();
		foreach ( $body['items'] as $object ) {
			if ( ! is_array( $object ) || ! isset( $object['tinuuid'] ) || ! is_scalar( $object['tinuuid'] ) ) {
				continue;
			}
			$variants = array();
			foreach ( isset( $object['variants'] ) && is_array( $object['variants'] ) ? $object['variants'] : array() as $variant ) {
				if ( is_array( $variant ) && isset( $variant['hid'] ) && is_scalar( $variant['hid'] ) ) {
					$variants[] = array(
						'hid'         => (string) $variant['hid'],
						'name'        => self::nullable( $variant, 'name' ),
						'preview_url' => self::nullable( $variant, 'preview_url' ),
					);
				}
			}
			$types   = isset( $object['activated_product_types'] ) && is_array( $object['activated_product_types'] ) ? $object['activated_product_types'] : array();
			$items[] = array(
				'tinuuid'                 => (string) $object['tinuuid'],
				'name'                    => self::nullable( $object, 'name' ),
				'preview_url'             => self::nullable( $object, 'preview_url' ),
				'url'                     => self::nullable( $object, 'url' ),
				'activated_product_types' => array_values( array_map( 'strval', array_filter( $types, 'is_scalar' ) ) ),
				'variants'                => $variants,
			);
		}
		return array(
			'items'       => $items,
			'page'        => isset( $body['page'] ) ? (int) $body['page'] : $query['page'],
			'pages_count' => isset( $body['pages_count'] ) ? max( 1, (int) $body['pages_count'] ) : 1,
			'total'       => isset( $body['total'] ) && is_numeric( $body['total'] ) ? (int) $body['total'] : null,
		);
	}

	/** How far the store is: its products in Vizbl, how many show a button, how many wait for the merchant. */
	public static function summary() {
		$count = function ( $state ) {
			$read = self::page( $state, null, null, 1, 1 );
			return $read['total'];
		};
		return array( 'products' => $count( 'all' ), 'linked' => $count( 'linked' ), 'needs_review' => $count( 'needs_review' ) );
	}

	public static function set_active( $link_id, $active ) {
		if ( ! is_bool( $active ) ) {
			throw Vizbl_Button_Error::invalid( 'active must be true or false' );
		}
		return self::link( self::ask( 'The link', 'PATCH', self::LINKS . '/' . rawurlencode( $link_id ), array( 'active' => $active ) ) );
	}

	/** Link a product (or one variant of it) to an object of the account, replacing the link of that kind. */
	public static function link_product( $b ) {
		$text = function ( $field, $max ) use ( $b ) {
			$value = isset( $b[ $field ] ) && is_string( $b[ $field ] ) ? trim( $b[ $field ] ) : '';
			return '' === $value || strlen( $value ) > $max ? null : $value;
		};
		$product = $text( 'product_id', 128 );
		$tinuuid = $text( 'tinuuid', 64 );
		if ( null === $product ) {
			throw Vizbl_Button_Error::invalid( 'product_id is required' );
		}
		if ( null === $tinuuid ) {
			throw Vizbl_Button_Error::invalid( 'tinuuid is required' );
		}
		if ( ! isset( $b['kind'] ) || ! in_array( $b['kind'], self::OBJECT_KINDS, true ) ) {
			throw Vizbl_Button_Error::invalid( esc_html( 'kind must be one of ' . implode( ', ', self::OBJECT_KINDS ) ) );
		}
		$host = strtolower( (string) wp_parse_url( home_url(), PHP_URL_HOST ) );
		$body = array(
			'store'        => array( 'platform' => Vizbl_Button_Store_Connection::PLATFORM, 'domain' => $host, 'external_id' => $host ),
			'product'      => array_filter( array( 'external_product_id' => $product, 'external_variant_id' => $text( 'variant_id', 128 ) ) ),
			'product_kind' => $b['kind'],
			'obj_id'       => $tinuuid,
		);
		$hid  = $text( 'variant_hid', 64 );
		if ( null !== $hid ) {
			$body['variant_hid'] = $hid;
		}
		return self::link( self::ask( 'The link', 'PUT', self::LINKS, $body ) );
	}
}
