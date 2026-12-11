<?php
defined( 'ABSPATH' ) || exit;

/**
 * The store's catalog for the Vizbl backend (VZ-2299), as packages/cloud/src/vizbl-store.ts sends it
 * for the hosted platforms. The storefront's <vizbl-button> asks Vizbl whether a product is linked
 * to a Vizbl object, so Vizbl has to know the products under the ids the tag sends:
 *   PUT /developer-api/stores/catalog   up to 100 products, and the ids of the products the store
 *                                       no longer has; the same batch again changes nothing
 * The whole catalog goes after a connection and a sync, a product when it changes, its id when it
 * is unpublished or deleted. Sent in the background by Action Scheduler (bundled with WooCommerce).
 */
class Vizbl_Button_Store_Catalog {
	const HOOK_ALL      = 'vizbl_button_send_catalog';
	const HOOK_PRODUCTS = 'vizbl_button_send_products';
	const GROUP         = 'vizbl-button';
	const PATH          = '/developer-api/stores/catalog';
	const BATCH         = 100;
	const MAX_ATTEMPTS  = 5;
	/** Field limits of the request: longer values are cut, extra list items dropped. */
	const LIMIT = array( 'id' => 128, 'title' => 512, 'text' => 255, 'url' => 2048, 'price' => 64, 'pixels' => 100000, 'images' => 50, 'categories' => 50, 'tags' => 250, 'variants' => 100, 'options' => 10 );
	/** The kinds Vizbl links from the catalog alone, by the widget of the button that shows on the product. */
	const AUTO_LINK_KIND = array( 'wallart' => 'wallart', 'try-on' => 'ai-try-on' );

	/** A widget Vizbl links products of by itself, where the site offers it (wall art: VZ-2518). */
	public static function links_by_itself( $widget ) {
		return array_key_exists( $widget, self::AUTO_LINK_KIND ) && Vizbl_Button_Vizbl::offers_widget( $widget );
	}

	/** @var array<string, bool> products that changed in this request */
	private static $changed = array();
	/** @var array<string, bool> products the store stopped showing in this request */
	private static $removed = array();

	public static function init() {
		add_action( self::HOOK_ALL, array( __CLASS__, 'send_all' ), 10, 2 );
		add_action( self::HOOK_PRODUCTS, array( __CLASS__, 'send_products' ), 10, 3 );
		add_action( 'woocommerce_new_product', array( __CLASS__, 'product_saved' ) );
		add_action( 'woocommerce_update_product', array( __CLASS__, 'product_saved' ) );
		add_action( 'woocommerce_new_product_variation', array( __CLASS__, 'variation_saved' ) );
		add_action( 'woocommerce_update_product_variation', array( __CLASS__, 'variation_saved' ) );
		add_action( 'transition_post_status', array( __CLASS__, 'status_changed' ), 10, 3 );
		add_action( 'before_delete_post', array( __CLASS__, 'product_deleted' ) );
		add_action( 'shutdown', array( __CLASS__, 'flush' ) );
	}

	/* ---------------- what changed ---------------- */

	public static function product_saved( $id ) {
		// Vizbl knows the products shoppers can open: a draft is not one of them.
		if ( 'publish' === get_post_status( $id ) ) {
			self::$changed[ (string) $id ] = true;
		}
	}

	/** A variation saved on its own (a price, a photo) changes what Vizbl knows of its product. */
	public static function variation_saved( $id ) {
		$parent = wp_get_post_parent_id( $id );
		if ( $parent ) {
			self::product_saved( $parent );
		}
	}

	public static function status_changed( $new, $old, $post ) {
		if ( 'product' !== $post->post_type || $new === $old ) {
			return;
		}
		if ( 'publish' === $old ) {
			self::$removed[ (string) $post->ID ] = true;
		} elseif ( 'publish' === $new ) {
			// published, or brought back from the trash: no product hook follows on its own
			self::$changed[ (string) $post->ID ] = true;
		}
	}

	public static function product_deleted( $id ) {
		if ( 'product' === get_post_type( $id ) ) {
			self::$removed[ (string) $id ] = true;
		}
	}

	/** Queue what this request changed, once, for a connected store. */
	public static function flush() {
		$removed = array_keys( self::$removed );
		$changed = array_values( array_diff( array_keys( self::$changed ), $removed ) );
		self::$changed = array();
		self::$removed = array();
		if ( ( $changed || $removed ) && null !== Vizbl_Button_Store_Connection::secret() && function_exists( 'as_enqueue_async_action' ) ) {
			as_enqueue_async_action( self::HOOK_PRODUCTS, array( $changed, $removed, 1 ), self::GROUP );
		}
	}

	/** Queue the whole catalog: after a connection, a sync, or a change of what Vizbl links on its own. */
	public static function queue_all() {
		if ( null !== Vizbl_Button_Store_Connection::secret() && function_exists( 'as_enqueue_async_action' ) ) {
			as_enqueue_async_action( self::HOOK_ALL, array( '', 1 ), self::GROUP );
		}
	}

	/**
	 * A button of a kind Vizbl links on its own was added, changed or removed: which products are of
	 * that kind changed with it, so the catalog goes again and its batches name the kinds anew.
	 *
	 * @param array $actions the button's action before and after the change.
	 */
	public static function buttons_changed( $actions ) {
		foreach ( $actions as $action ) {
			if ( is_array( $action ) && 'vizbl' === $action['type'] && self::links_by_itself( $action['widget'] ) ) {
				self::queue_all();
				return;
			}
		}
	}

	/* ---------------- a product as the request takes it ---------------- */

	private static function text( $value, $max ) {
		$text = is_scalar( $value ) ? trim( (string) $value ) : '';
		return '' === $text ? null : mb_substr( $text, 0, $max );
	}

	private static function items( $values, $max ) {
		$kept = array();
		foreach ( (array) $values as $value ) {
			$text = self::text( $value, self::LIMIT['text'] );
			if ( null !== $text ) {
				$kept[] = $text;
			}
		}
		return $kept ? array_slice( $kept, 0, $max ) : null;
	}

	/** An absolute http(s) address, or null: Vizbl refuses a picture address in any other form. */
	private static function address( $url ) {
		return is_string( $url ) && strlen( $url ) <= self::LIMIT['url'] && preg_match( '#^https?://#i', $url ) && wp_http_validate_url( $url ) ? $url : null;
	}

	/** A price as the storefront shows it. */
	private static function price( $amount ) {
		if ( null === $amount || '' === $amount || ! is_numeric( $amount ) ) {
			return null;
		}
		return self::text( html_entity_decode( wp_strip_all_tags( wc_price( (float) $amount ) ), ENT_QUOTES, 'UTF-8' ), self::LIMIT['price'] );
	}

	/** Every photo of the product, the main one first, with its pixel size. */
	private static function images( $product ) {
		$images = array();
		foreach ( array_unique( array_filter( array_merge( array( $product->get_image_id() ), $product->get_gallery_image_ids() ) ) ) as $attachment ) {
			$src = wp_get_attachment_image_src( (int) $attachment, 'full' );
			$url = $src ? self::address( $src[0] ) : null;
			if ( null === $url ) {
				continue;
			}
			$image = array( 'url' => $url );
			foreach ( array( 'width' => 1, 'height' => 2 ) as $side => $index ) {
				$pixels = isset( $src[ $index ] ) ? (int) $src[ $index ] : 0;
				if ( $pixels > 0 && $pixels <= self::LIMIT['pixels'] ) {
					$image[ $side ] = $pixels;
				}
			}
			$images[] = $image;
		}
		return array_slice( $images, 0, self::LIMIT['images'] );
	}

	private static function without_nulls( $fields ) {
		return array_filter( $fields, array( 'Vizbl_Button_Buttons', 'not_null' ) );
	}

	/**
	 * A published product as the catalog request takes it, or null for one Vizbl would refuse whole
	 * (no title): one such product must not cost its batch.
	 *
	 * @param array $p the product as Vizbl_Button_Catalog::normalize() gives it.
	 */
	public static function describe( $p ) {
		$product = wc_get_product( (int) $p['id'] );
		$title   = self::text( $p['title'], self::LIMIT['title'] );
		if ( ! $product || null === $title ) {
			return null;
		}
		$variants = array();
		// A variant the shopper chooses by options; one without them is the product itself.
		foreach ( $p['variants'] as $v ) {
			$options = (array) $v['options'];
			if ( ! $options ) {
				continue;
			}
			$variants[] = self::without_nulls(
				array(
					'external_variant_id' => mb_substr( $v['id'], 0, self::LIMIT['id'] ),
					'sku'                 => self::text( $v['sku'], self::LIMIT['text'] ),
					'title'               => self::text( $v['title'], self::LIMIT['title'] ),
					'options'             => self::items( array_values( $options ), self::LIMIT['options'] ),
					'price'               => self::price( $v['price'] ),
					'image_url'           => self::address( $v['image'] ),
				)
			);
		}
		$variants = array_slice( $variants, 0, self::LIMIT['variants'] );
		$images   = self::images( $product );
		$only     = $variants ? null : ( isset( $p['variants'][0] ) ? $p['variants'][0] : null );
		return self::without_nulls(
			array(
				'external_product_id' => mb_substr( $p['id'], 0, self::LIMIT['id'] ),
				'title'               => $title,
				'url'                 => self::text( $p['url'], self::LIMIT['url'] ),
				'image_url'           => $images ? $images[0]['url'] : null,
				'images'              => $images ? $images : null,
				'sku'                 => $only ? self::text( $only['sku'], self::LIMIT['text'] ) : null,
				'price'               => $only ? self::price( $only['price'] ) : null,
				'product_type'        => self::text( $p['type'], self::LIMIT['text'] ),
				'categories'          => self::items( $p['collections'], self::LIMIT['categories'] ),
				'tags'                => self::items( $p['tags'], self::LIMIT['tags'] ),
				'variants'            => $variants ? $variants : null,
			)
		);
	}

	/** The kinds Vizbl links a product by on its own: those of the active buttons that show on it. */
	private static function auto_link_kinds( $p, $buttons ) {
		$kinds = array();
		foreach ( $buttons as $button ) {
			if ( Vizbl_Button_Buttons::rule_matches( $button['rule'], $p ) ) {
				$kinds[ self::AUTO_LINK_KIND[ $button['action']['widget'] ] ] = true;
			}
		}
		$kinds = array_keys( $kinds );
		sort( $kinds );
		return $kinds;
	}

	/* ---------------- sending ---------------- */

	private static function store() {
		$host = strtolower( (string) wp_parse_url( home_url(), PHP_URL_HOST ) );
		return array( 'platform' => Vizbl_Button_Store_Connection::PLATFORM, 'domain' => $host, 'external_id' => $host );
	}

	/**
	 * One request. Answers whether to go on: false when Vizbl is busy (the caller tries the whole
	 * action again later). A refusal that a retry would not change is thrown, for Action Scheduler's log.
	 */
	private static function put( $batch ) {
		$answer = Vizbl_Button_Store_Connection::as_store( 'PUT', self::PATH, array( 'store' => self::store() ) + $batch );
		if ( $answer['status'] >= 200 && $answer['status'] < 300 ) {
			return true;
		}
		if ( 0 === $answer['status'] || 429 === $answer['status'] || $answer['status'] >= 500 ) {
			return false;
		}
		throw new RuntimeException( 'Vizbl refused the catalog (HTTP ' . (int) $answer['status'] . ')' ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped -- an Action Scheduler log line, never printed as HTML.
	}

	/** Sends these products, in batches by the kinds Vizbl links on its own; false when it is busy. */
	private static function put_products( $products ) {
		$buttons = array_values(
			array_filter(
				Vizbl_Button_Buttons::all(),
				function ( $b ) {
					return 'active' === $b['status'] && 'vizbl' === $b['action']['type'] && self::links_by_itself( $b['action']['widget'] );
				}
			)
		);
		$groups = array();
		foreach ( $products as $p ) {
			$described = self::describe( $p );
			if ( null === $described ) {
				continue;
			}
			$kinds = self::auto_link_kinds( $p, $buttons );
			$key   = implode( ',', $kinds );
			if ( ! isset( $groups[ $key ] ) ) {
				$groups[ $key ] = array( 'kinds' => $kinds, 'products' => array() );
			}
			$groups[ $key ]['products'][] = $described;
		}
		foreach ( $groups as $group ) {
			$batch = array( 'products' => $group['products'] ) + ( $group['kinds'] ? array( 'auto_link_kinds' => $group['kinds'] ) : array() );
			if ( ! self::put( $batch ) ) {
				return false;
			}
		}
		return true;
	}

	/** The same action again, later, while Vizbl is busy; given up after MAX_ATTEMPTS. */
	private static function retry( $hook, $args, $attempt ) {
		if ( $attempt < self::MAX_ATTEMPTS && function_exists( 'as_schedule_single_action' ) ) {
			as_schedule_single_action( time() + 60 * ( 2 ** $attempt ), $hook, array_merge( $args, array( $attempt + 1 ) ), self::GROUP );
		}
	}

	/** The whole catalog, a page per action: the next page is queued once this one is sent. */
	public static function send_all( $cursor = '', $attempt = 1 ) {
		if ( null === Vizbl_Button_Store_Connection::secret() ) {
			return;
		}
		try {
			$page = Vizbl_Button_Catalog::page( '' === $cursor ? null : $cursor, self::BATCH );
			if ( ! self::put_products( $page['items'] ) ) {
				self::retry( self::HOOK_ALL, array( $cursor ), (int) $attempt );
				return;
			}
		} catch ( Vizbl_Button_Error $e ) {
			return; // the key is over: the connection was forgotten, there is nothing to send with
		}
		if ( $page['next'] && function_exists( 'as_enqueue_async_action' ) ) {
			as_enqueue_async_action( self::HOOK_ALL, array( $page['next'], 1 ), self::GROUP );
		}
	}

	/** The products that changed, and the ids of those the store no longer shows. */
	public static function send_products( $changed, $removed, $attempt = 1 ) {
		if ( null === Vizbl_Button_Store_Connection::secret() ) {
			return;
		}
		$changed = array_values( array_map( 'strval', (array) $changed ) );
		$removed = array_values( array_map( 'strval', (array) $removed ) );
		try {
			foreach ( array_chunk( $removed, self::BATCH ) as $ids ) {
				if ( ! self::put( array( 'removed_external_product_ids' => $ids ) ) ) {
					self::retry( self::HOOK_PRODUCTS, array( $changed, $removed ), (int) $attempt );
					return;
				}
			}
			foreach ( array_chunk( $changed, self::BATCH ) as $ids ) {
				// A product unpublished since it was queued is no longer one Vizbl should know.
				$products = array_values( array_filter( array_map( array( 'Vizbl_Button_Catalog', 'get' ), $ids ) ) );
				if ( $products && ! self::put_products( $products ) ) {
					self::retry( self::HOOK_PRODUCTS, array( $changed, array() ), (int) $attempt );
					return;
				}
			}
		} catch ( Vizbl_Button_Error $e ) {
			return; // the key is over: the connection was forgotten, there is nothing to send with
		}
	}
}
