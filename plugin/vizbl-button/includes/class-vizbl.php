<?php
defined( 'ABSPATH' ) || exit;
// phpcs:disable WordPress.DB.DirectDatabaseQuery -- Vizbl Button keeps its own tables; post meta and options are read by prefix.

/**
 * Vizbl widgets (VZ-2075): the `vizbl` button action, the shop's public widget keys and their
 * check — the same rules as packages/cloud/src/vizbl.ts. Vizbl keeps the links between store
 * products and its objects, so the plugin holds no bindings of its own (VZ-2300); keys live in the
 * option "vizbl_button_vizbl".
 */
class Vizbl_Button_Vizbl {
	const NS           = 'vizbl';
	const WIDGETS      = array( 'core-ar', 'model-viewer', 'wallart', 'rugs', 'flooring', 'try-on' );
	const CORE_MODES   = array( 'ar-viewer', 'ar-one-click', 'advanced-ar' );
	const TRY_ON_TYPES = array( 'full-body', 'upper-body', 'lower-body', 'footwear', 'headwear', 'eyewear', 'neck', 'wrist', 'bag', 'waist' );
	const LANGUAGES    = array( 'en', 'ru', 'ar' );
	const PUBLIC_KEY   = '#^pk_[A-Za-z0-9_-]{8,128}$#';
	const KEY_ID       = '#^(core-ar|wallart|rugs|flooring|ai-try-on:[a-z-]+)$#';

	const API_BASE = 'https://api.vizbl.com';
	const WALLART  = 'wallart';

	/** The account's cabinet (front/space `apps/core-ar`) is this subdomain of the brand's site, as Cloud's BRAND_CABINET_URL defaults. */
	const CABINET_SUBDOMAIN = 'core-ar';

	/**
	 * Wall art (posters) in this release (VZ-2518), as VIZBL_WALLART_ENABLED is in Cloud: off unless
	 * wp-config.php says define( 'VIZBL_BUTTON_WALLART_ENABLED', true ); the filter
	 * vizbl_button_wallart_enabled has the last word. Off, the plugin makes no Wall Art button by itself,
	 * links no product as wall art and shows no wall art link. A Wall Art button the store has stays as it is.
	 */
	public static function wallart_enabled() {
		$on = defined( 'VIZBL_BUTTON_WALLART_ENABLED' ) && true === constant( 'VIZBL_BUTTON_WALLART_ENABLED' );
		return true === apply_filters( 'vizbl_button_wallart_enabled', $on );
	}

	/** Whether this site offers a widget: every one but wall art, which only while it is switched on. */
	public static function offers_widget( $widget ) {
		return self::WALLART !== $widget || self::wallart_enabled();
	}

	/**
	 * The Vizbl API the plugin talks to. A test store points it at the dev API in wp-config.php:
	 * define( 'VIZBL_BUTTON_API_BASE', 'https://api-dev.vizbl.com' ); the filter vizbl_button_api_base has the last word.
	 */
	public static function api_base() {
		$base = defined( 'VIZBL_BUTTON_API_BASE' ) ? (string) constant( 'VIZBL_BUTTON_API_BASE' ) : self::API_BASE;
		return rtrim( (string) apply_filters( 'vizbl_button_api_base', $base ), '/' );
	}

	/**
	 * The cabinet where the merchant manages the account, which the admin links to (VZ-2647). A test store on
	 * the dev API opens the dev cabinet, set in wp-config.php:
	 * define( 'VIZBL_BUTTON_CABINET_URL', 'https://core-ar-dev.vizbl.com' ); the filter vizbl_button_cabinet_url has the last word.
	 */
	public static function cabinet_url() {
		$url = defined( 'VIZBL_BUTTON_CABINET_URL' ) ? (string) constant( 'VIZBL_BUTTON_CABINET_URL' ) : 'https://' . self::CABINET_SUBDOMAIN . '.' . VIZBL_BUTTON_DOMAIN;
		return rtrim( (string) apply_filters( 'vizbl_button_cabinet_url', $url ), '/' );
	}

	/* ---------------- the action ---------------- */

	public static function validate_action( $raw ) {
		$widget = isset( $raw['widget'] ) ? $raw['widget'] : '';
		if ( ! in_array( $widget, self::WIDGETS, true ) ) {
			throw Vizbl_Button_Error::invalid( 'widget must be one of ' . implode( ', ', self::WIDGETS ) ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped
		}
		$out = array( 'type' => 'vizbl', 'widget' => $widget );
		if ( 'core-ar' === $widget ) {
			$mode = isset( $raw['mode'] ) ? $raw['mode'] : 'ar-viewer';
			if ( ! in_array( $mode, self::CORE_MODES, true ) ) {
				throw Vizbl_Button_Error::invalid( 'mode must be one of ' . implode( ', ', self::CORE_MODES ) ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped
			}
			$out['mode'] = $mode;
		} elseif ( isset( $raw['mode'] ) ) {
			throw Vizbl_Button_Error::invalid( 'mode applies to the core-ar widget only' );
		}
		if ( 'try-on' === $widget ) {
			$t = isset( $raw['product_type'] ) ? $raw['product_type'] : '';
			if ( ! in_array( $t, self::TRY_ON_TYPES, true ) ) {
				throw Vizbl_Button_Error::invalid( 'product_type must be one of ' . implode( ', ', self::TRY_ON_TYPES ) ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped
			}
			$out['product_type'] = $t;
		} elseif ( isset( $raw['product_type'] ) ) {
			throw Vizbl_Button_Error::invalid( 'product_type applies to the try-on widget only' );
		}
		if ( isset( $raw['units'] ) ) {
			if ( ! is_array( $raw['units'] ) ) {
				throw Vizbl_Button_Error::invalid( 'units must be an object' );
			}
			$u     = $raw['units'];
			$units = array();
			if ( isset( $u['size'] ) ) {
				if ( ! in_array( $u['size'], array( 'cm', 'inch' ), true ) ) {
					throw Vizbl_Button_Error::invalid( 'units.size must be cm or inch' );
				}
				$units['size'] = $u['size'];
			}
			if ( isset( $u['display'] ) ) {
				if ( ! in_array( $u['display'], array( 'cm', 'in' ), true ) ) {
					throw Vizbl_Button_Error::invalid( 'units.display must be cm or in' );
				}
				$units['display'] = $u['display'];
			}
			if ( isset( $u['dimension'] ) ) {
				if ( ! in_array( $u['dimension'], array( 'm', 'cm', 'in' ), true ) ) {
					throw Vizbl_Button_Error::invalid( 'units.dimension must be m, cm or in' );
				}
				$units['dimension'] = $u['dimension'];
			}
			if ( $units ) {
				$out['units'] = $units;
			}
		}
		if ( isset( $raw['language'] ) ) {
			if ( ! in_array( $raw['language'], self::LANGUAGES, true ) ) {
				throw Vizbl_Button_Error::invalid( 'language must be en, ru or ar' );
			}
			$out['language'] = $raw['language'];
		}
		return $out;
	}

	/** Which public key the widget uses (one per product type; AI Try-On one per zone). */
	public static function key_id( $a ) {
		if ( 'core-ar' === $a['widget'] || 'model-viewer' === $a['widget'] ) {
			return 'core-ar';
		}
		if ( 'try-on' === $a['widget'] ) {
			return 'ai-try-on:' . ( isset( $a['product_type'] ) ? $a['product_type'] : '' );
		}
		return $a['widget'];
	}

	/* ---------------- keys ---------------- */

	public static function settings() {
		$s = get_option( 'vizbl_button_vizbl', array() );
		$s = is_array( $s ) ? $s : array();
		$checks = isset( $s['checks'] ) && is_array( $s['checks'] ) ? $s['checks'] : array();
		foreach ( $checks as $id => $check ) {
			// VZ-2648: checks saved before the fix carry a +00:00 offset, which the admin rejects
			if ( is_array( $check ) && isset( $check['at'] ) && is_string( $check['at'] ) ) {
				$t = strtotime( $check['at'] );
				$checks[ $id ]['at'] = false === $t ? self::iso_time( time() ) : self::iso_time( $t );
			}
		}
		return array( 'keys' => isset( $s['keys'] ) && is_array( $s['keys'] ) ? $s['keys'] : array(), 'checks' => $checks );
	}

	/** UTC with a Z, the only date-time form the admin's schema accepts (VZ-2648). */
	private static function iso_time( $t ) {
		return gmdate( 'Y-m-d\TH:i:s\Z', $t );
	}

	private static function save( $s ) {
		update_option( 'vizbl_button_vizbl', $s, 'no' );
	}

	public static function set_keys( $keys ) {
		if ( ! is_array( $keys ) ) {
			throw Vizbl_Button_Error::invalid( 'keys must be an object' );
		}
		$s = self::settings();
		foreach ( $keys as $id => $v ) {
			if ( ! preg_match( self::KEY_ID, (string) $id ) ) {
				throw Vizbl_Button_Error::invalid( "unknown key id $id" ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped
			}
			$next = ( '' === $v || null === $v ) ? null : ( is_string( $v ) && preg_match( self::PUBLIC_KEY, trim( $v ) ) ? trim( $v ) : false );
			if ( false === $next ) {
				throw Vizbl_Button_Error::invalid( "$id: a public key looks like pk_…" ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped
			}
			$cur = isset( $s['keys'][ $id ] ) ? $s['keys'][ $id ] : null;
			if ( $cur !== $next ) {
				unset( $s['checks'][ $id ] ); // a changed or removed key forgets its check
			}
			if ( null === $next ) {
				unset( $s['keys'][ $id ] );
			} else {
				$s['keys'][ $id ] = $next;
			}
		}
		self::save( $s );
		return array( 'keys' => $s['keys'] );
	}

	public static function activation_url( $key_id ) {
		$base = self::api_base();
		if ( 'core-ar' === $key_id ) {
			return $base . '/public/widget/activate-core';
		}
		if ( 0 === strpos( $key_id, 'ai-try-on:' ) ) {
			return $base . '/public/widget/activate-try-on';
		}
		return $base . '/public/widget/activate-wallart?productType=' . rawurlencode( $key_id );
	}

	/** Map a refusal like the Core AR widget runtime does. */
	public static function check_code( $status, $body ) {
		$b    = is_array( $body ) ? $body : array();
		$hint = strtolower( implode( ' ', array_filter( array_map( function ( $k ) use ( $b ) { return isset( $b[ $k ] ) && is_string( $b[ $k ] ) ? $b[ $k ] : ''; }, array( 'code', 'error', 'message' ) ) ) ) );
		if ( $status >= 200 && $status < 300 ) {
			return 'ok';
		}
		if ( 429 === $status ) {
			return 'RATE_LIMITED';
		}
		if ( $status >= 500 ) {
			return 'API_UNAVAILABLE';
		}
		if ( false !== strpos( $hint, 'domain' ) || false !== strpos( $hint, 'origin' ) ) {
			return 'DOMAIN_NOT_ALLOWED';
		}
		if ( false !== strpos( $hint, 'revoked' ) ) {
			return 'KEY_REVOKED';
		}
		if ( false !== strpos( $hint, 'expired' ) ) {
			return 'KEY_EXPIRED';
		}
		if ( false !== strpos( $hint, 'balance' ) || false !== strpos( $hint, 'token' ) ) {
			return 'NO_TOKENS';
		}
		if ( 401 === $status || 403 === $status ) {
			return 'INVALID_KEY';
		}
		return 'REQUEST_FAILED';
	}

	/** Activate the widget the way the storefront would: POST with the key and the store's origin. */
	public static function check_key( $key_id ) {
		$s = self::settings();
		if ( empty( $s['keys'][ $key_id ] ) ) {
			throw Vizbl_Button_Error::invalid( "no key saved for $key_id" ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped
		}
		$origin  = 'https://' . wp_parse_url( home_url(), PHP_URL_HOST );
		$r       = wp_remote_post(
			self::activation_url( $key_id ),
			array(
				'timeout' => 8,
				'headers' => array( 'x-api-key' => $s['keys'][ $key_id ], 'Origin' => $origin, 'x-app-type' => 'vizbl', 'Accept' => 'application/json' ),
			)
		);
		$code    = 'REQUEST_FAILED';
		$message = null;
		if ( ! is_wp_error( $r ) ) {
			$status = (int) wp_remote_retrieve_response_code( $r );
			$body   = json_decode( (string) wp_remote_retrieve_body( $r ), true );
			$code   = self::check_code( $status, $body );
			if ( 'ok' !== $code && is_array( $body ) && isset( $body['message'] ) && is_string( $body['message'] ) ) {
				$message = substr( $body['message'], 0, 200 );
			}
		}
		$check = array_filter( array( 'key_id' => $key_id, 'code' => $code, 'origin' => $origin, 'at' => self::iso_time( time() ), 'message' => $message ) );
		$s['checks'][ $key_id ] = $check;
		self::save( $s );
		return $check;
	}

	public static function domains_for( $host ) {
		$h = strtolower( preg_replace( '#/.*$#', '', preg_replace( '#^https?://#', '', (string) $host ) ) );
		if ( '' === $h ) {
			return array();
		}
		$bare = preg_replace( '/^www\./', '', $h );
		return $bare === $h ? array( $h, 'www.' . $h ) : array( $bare, $h );
	}

	/** Fill the public key into a vizbl action for the storefront; null = leave the button out. */
	public static function with_key( $action, $settings ) {
		if ( 'vizbl' !== $action['type'] ) {
			return $action;
		}
		$id = self::key_id( $action );
		if ( empty( $settings['keys'][ $id ] ) ) {
			return null;
		}
		$action['key'] = $settings['keys'][ $id ];
		return $action;
	}

	/* ---------------- the catalog's size and merchant fields ---------------- */

	private static function all_products() {
		global $wpdb;
		return array_map( 'intval', $wpdb->get_col( "SELECT ID FROM {$wpdb->posts} WHERE post_type = 'product' AND post_status = 'publish' ORDER BY ID LIMIT 2000" ) );
	}

	/** How many products the store's catalog holds: the evidence that the store is connected. */
	public static function coverage() {
		return array( 'products' => count( self::all_products() ) );
	}

	/** Merchant fields with fill counts (what the editor offers for a button's link or file). */
	public static function fields() {
		$ids  = self::all_products();
		$prod = array();
		$var  = array();
		$nv   = 0;
		foreach ( $ids as $id ) {
			$p = wc_get_product( $id );
			if ( ! $p ) {
				continue;
			}
			foreach ( Vizbl_Button_Catalog::fields( $p ) as $k => $v ) {
				$prod[ $k ][] = $v;
			}
			$children = $p->is_type( 'variable' ) ? $p->get_children() : array();
			foreach ( $children as $vid ) {
				$v = wc_get_product( $vid );
				if ( ! $v ) {
					continue;
				}
				$nv++;
				foreach ( Vizbl_Button_Catalog::fields( $v ) as $k => $val ) {
					$var[ $k ][] = $val;
				}
			}
		}
		$kind = function ( $v ) {
			return is_numeric( str_replace( ',', '.', $v ) ) ? 'number' : ( preg_match( '#^https://#i', $v ) ? 'url' : 'text' );
		};
		$out  = array();
		foreach ( array( 'product' => array( $prod, count( $ids ) ), 'variant' => array( $var, $nv ) ) as $owner => $pair ) {
			foreach ( $pair[0] as $k => $vals ) {
				$out[] = array( 'key' => $k, 'owner' => $owner, 'filled' => count( $vals ), 'of' => $pair[1], 'kind' => $kind( $vals[0] ), 'samples' => array_slice( array_values( array_unique( $vals ) ), 0, 3 ) );
			}
		}
		usort( $out, function ( $a, $b ) { return ( $b['filled'] / max( 1, $b['of'] ) <=> $a['filled'] / max( 1, $a['of'] ) ); } );
		return $out;
	}
}
