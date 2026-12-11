<?php
defined( 'ABSPATH' ) || exit;
// phpcs:disable WordPress.DB.DirectDatabaseQuery -- Vizbl Button keeps its own tables (buttons, connections, events, clicks); post meta and options are read by prefix.

/**
 * REST routes with Cloud's contracts (tests/contract):
 *   /wp-json/vizbl-button/v1/…        Connections API, Bearer bna_live_ key
 *   /wp-json/vizbl-button/internal/…  merchant API, a signed-in user with manage_woocommerce
 * Errors are {"error": "...", "message": "..."} like Cloud, not WP_Error.
 */
class Vizbl_Button_REST {
	const V1       = 'vizbl-button/v1';
	const INTERNAL = 'vizbl-button/internal';

	/** @var array|null the authenticated connection for the current /v1 request */
	private static $conn = null;

	public static function register() {
		$v1 = array(
			array( 'GET', '/shop', 'v1_shop' ),
			array( 'GET', '/products', 'v1_products' ),
			array( 'GET', '/products/(?P<id>\d+)', 'v1_product' ),
			array( 'PUT', '/data', 'v1_put_data' ),
			array( 'GET', '/data', 'v1_get_data' ),
			array( 'DELETE', '/data', 'v1_delete_data' ),
		);
		foreach ( $v1 as $r ) {
			register_rest_route( self::V1, $r[1], array( 'methods' => $r[0], 'callback' => self::wrap( $r[2] ), 'permission_callback' => array( __CLASS__, 'v1_auth' ) ) );
		}
		register_rest_route( self::V1, '/webhooks/test', array( 'methods' => 'POST', 'callback' => self::wrap( 'v1_webhook_test' ), 'permission_callback' => array( __CLASS__, 'v1_auth' ) ) );
		register_rest_route( self::V1, '/e', array( 'methods' => 'POST', 'callback' => array( __CLASS__, 'beacon' ), 'permission_callback' => '__return_true' ) );
		// The service exchanges its one-time code here (no key yet).
		register_rest_route( self::V1, '/connect/token', array( 'methods' => 'POST', 'callback' => self::wrap( 'connect_token' ), 'permission_callback' => '__return_true' ) );

		$internal = array(
			array( 'GET', '/shop', 'shop' ),
			array( 'GET', '/buttons', 'buttons' ),
			array( 'POST', '/buttons', 'create_button' ),
			array( 'POST', '/buttons/reorder', 'reorder' ),
			array( 'GET', '/buttons/(?P<id>[0-9a-f-]{36})', 'button' ),
			array( 'PUT', '/buttons/(?P<id>[0-9a-f-]{36})', 'update_button' ),
			array( 'POST', '/buttons/(?P<id>[0-9a-f-]{36})/status', 'button_status' ),
			array( 'DELETE', '/buttons/(?P<id>[0-9a-f-]{36})', 'delete_button' ),
			array( 'GET', '/placement', 'placement' ),
			array( 'PUT', '/placement', 'save_placement' ),
			array( 'GET', '/theme', 'theme' ),
			array( 'GET', '/connections', 'connections' ),
			array( 'POST', '/connections', 'create_connection' ),
			array( 'GET', '/connections/(?P<id>[0-9a-f-]{36})', 'connection' ),
			array( 'POST', '/connections/(?P<id>[0-9a-f-]{36})/revoke', 'revoke' ),
			array( 'POST', '/connections/(?P<id>[0-9a-f-]{36})/rotate', 'rotate' ),
			array( 'POST', '/connections/(?P<id>[0-9a-f-]{36})/test-event', 'test_event' ),
			array( 'POST', '/connect/preview', 'connect_preview' ),
			array( 'POST', '/connect/approve', 'connect_approve' ),
			array( 'GET', '/presets', 'presets' ),
			array( 'GET', '/catalog/facets', 'facets' ),
			array( 'GET', '/catalog/sample', 'sample' ),
			array( 'GET', '/storefront-model/(?P<id>\d+)', 'storefront_model' ),
			array( 'GET', '/assistant/status', 'assistant_status' ),
			array( 'GET', '/assistant/first-run', 'assistant_first_run' ),
			array( 'POST', '/assistant/messages', 'assistant_message' ),
			array( 'GET', '/assistant/sessions/(?P<id>[0-9a-fA-F-]{36})', 'assistant_conversation' ),
			array( 'POST', '/assistant/undo', 'assistant_undo' ),
			array( 'POST', '/assistant/proposals/(?P<id>[0-9a-fA-F-]{36})/(?P<verb>apply|discard)', 'assistant_proposal' ),
			array( 'GET', '/vizbl', 'vizbl' ),
			array( 'PUT', '/vizbl/keys', 'vizbl_keys' ),
			array( 'POST', '/vizbl/keys/check', 'vizbl_check' ),
			array( 'POST', '/vizbl/connect/start', 'vizbl_connect_start' ),
			array( 'POST', '/vizbl/sync', 'vizbl_sync' ),
			array( 'DELETE', '/vizbl/connect', 'vizbl_disconnect' ),
			array( 'GET', '/vizbl/objects', 'vizbl_objects' ),
			array( 'GET', '/vizbl/store-products', 'vizbl_store_products' ),
			array( 'GET', '/vizbl/store-products/summary', 'vizbl_store_products_summary' ),
			array( 'GET', '/vizbl/billing', 'vizbl_billing' ),
			array( 'PATCH', '/vizbl/store-product-links/(?P<id>[0-9a-fA-F-]{36})', 'vizbl_link_active' ),
			array( 'PUT', '/vizbl/store-product-links', 'vizbl_link_product' ),
			array( 'GET', '/catalog/fields', 'catalog_fields' ),
		);
		foreach ( $internal as $r ) {
			register_rest_route( self::INTERNAL, $r[1], array( 'methods' => $r[0], 'callback' => self::wrap( $r[2] ), 'permission_callback' => array( __CLASS__, 'merchant' ) ) );
		}
	}

	/* ---------------- plumbing ---------------- */

	private static function json( $data, $status = 200 ) {
		$r = new WP_REST_Response( $data, $status );
		$r->header( 'Cache-Control', 'no-store' );
		return $r;
	}

	private static function error( $code, $message, $status ) {
		return self::json( array_filter( array( 'error' => $code, 'message' => $message ) ), $status );
	}

	private static function wrap( $method ) {
		return function ( WP_REST_Request $req ) use ( $method ) {
			try {
				$out = call_user_func( array( __CLASS__, $method ), $req );
				return $out instanceof WP_REST_Response ? $out : self::json( $out );
			} catch ( Vizbl_Button_Error $e ) {
				return self::error( $e->code_name, $e->getMessage(), $e->status );
			}
		};
	}

	private static function body( WP_REST_Request $req ) {
		$b = $req->get_json_params();
		return is_array( $b ) ? $b : array();
	}

	public static function merchant( WP_REST_Request $req ) {
		if ( ! current_user_can( 'manage_woocommerce' ) ) {
			return new WP_Error( 'unauthorized', 'Sign in as a store manager.', array( 'status' => 401 ) );
		}
		return true;
	}

	public static function v1_auth( WP_REST_Request $req ) {
		$h = (string) $req->get_header( 'authorization' );
		if ( '' === $h && isset( $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ) ) { // some hosts drop Authorization
			$h = sanitize_text_field( wp_unslash( $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ) );
		}
		self::$conn = preg_match( '/^Bearer\s+(\S+)$/', $h, $m ) ? Vizbl_Button_Connections::authenticate( $m[1] ) : null;
		if ( ! self::$conn ) {
			return new WP_Error( 'unauthorized', 'unauthorized', array( 'status' => 401 ) );
		}
		return true;
	}

	private static function need( $scope ) {
		if ( ! in_array( $scope, self::$conn['scopes'], true ) ) {
			throw new Vizbl_Button_Error( 'forbidden', 'requires scope ' . $scope, 403 ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped -- becomes a JSON error message, never printed as HTML.
		}
	}

	/* ---------------- Connections API ---------------- */

	private static function public_product( $p ) {
		unset( $p['fields'] );
		return $p;
	}

	public static function v1_shop() {
		$host = wp_parse_url( home_url(), PHP_URL_HOST );
		return array( 'platform' => 'woocommerce', 'domains' => array( $host ), 'primary_domain' => $host, 'locale' => get_locale(), 'currency' => get_woocommerce_currency(), 'weight_unit' => get_option( 'woocommerce_weight_unit' ) );
	}

	public static function v1_products( WP_REST_Request $req ) {
		self::need( 'products:read' );
		$since = $req->get_param( 'updated_since' );
		$ts    = $since ? strtotime( $since ) : null;
		if ( $since && ! $ts ) {
			throw Vizbl_Button_Error::invalid( 'updated_since must be an ISO date' );
		}
		$page = Vizbl_Button_Catalog::page( $req->get_param( 'cursor' ), $req->get_param( 'limit' ) ? $req->get_param( 'limit' ) : 100, $ts );
		return array( 'items' => array_map( array( __CLASS__, 'public_product' ), $page['items'] ), 'next_cursor' => $page['next'] );
	}

	public static function v1_product( WP_REST_Request $req ) {
		self::need( 'products:read' );
		$p = Vizbl_Button_Catalog::get( $req['id'] );
		if ( ! $p ) {
			throw Vizbl_Button_Error::not_found( 'product not found' );
		}
		return $p;
	}

	private static function items( WP_REST_Request $req ) {
		$b    = self::body( $req );
		$list = isset( $b['items'] ) ? $b['items'] : ( vizbl_button_is_list( $b ) ? $b : null );
		if ( ! is_array( $list ) || ! $list || count( $list ) > 250 ) {
			throw Vizbl_Button_Error::invalid( 'body must be {"items": [...]} with 1–250 items' );
		}
		return $list;
	}

	public static function v1_put_data( WP_REST_Request $req ) {
		self::need( 'data:write' );
		$r = Vizbl_Button_Data::put( self::$conn, self::items( $req ) );
		return self::json( $r, $r['errors'] && ! $r['written'] ? 400 : 200 );
	}

	public static function v1_get_data( WP_REST_Request $req ) {
		self::need( 'data:write' );
		$owner = $req->get_param( 'owner' );
		if ( $owner && ! in_array( $owner, array( 'shop', 'product', 'variant' ), true ) ) {
			throw Vizbl_Button_Error::invalid( 'owner must be shop, product or variant' );
		}
		return array( 'items' => Vizbl_Button_Data::list_values( self::$conn, $owner, $req->get_param( 'owner_id' ), $req->get_param( 'namespace' ) ) );
	}

	public static function v1_delete_data( WP_REST_Request $req ) {
		self::need( 'data:write' );
		return array( 'deleted' => Vizbl_Button_Data::delete( self::$conn, self::items( $req ) ) );
	}

	public static function v1_webhook_test() {
		if ( ! self::$conn['webhook_url'] ) {
			return self::error( 'invalid_request', 'this connection has no webhook_url', 400 );
		}
		Vizbl_Button_Events::enqueue( self::$conn['id'], 'ping', array( 'connection_id' => self::$conn['id'], 'test' => true ) );
		return self::json( array( 'queued' => true ), 202 );
	}

	public static function connect_token( WP_REST_Request $req ) {
		$b = self::body( $req );
		return Vizbl_Button_Preset::exchange( isset( $b['code'] ) ? $b['code'] : null, isset( $b['redirect_uri'] ) ? $b['redirect_uri'] : null );
	}

	/** Click beacon: {"s": shop, "b": button id}. No cookies, IP not stored. */
	public static function beacon( WP_REST_Request $req ) {
		global $wpdb;
		$b  = json_decode( (string) $req->get_body(), true );
		$id = is_array( $b ) && isset( $b['b'] ) && is_string( $b['b'] ) ? $b['b'] : '';
		if ( preg_match( '/^[0-9a-f-]{36}$/', $id ) && $wpdb->get_var( $wpdb->prepare( "SELECT 1 FROM %i WHERE id = %s AND status = 'active'", Vizbl_Button_DB::table( 'buttons' ), $id ) ) ) {
			$wpdb->query( $wpdb->prepare( 'INSERT INTO %i (button_id, day, count) VALUES (%s, %s, 1) ON DUPLICATE KEY UPDATE count = count + 1', Vizbl_Button_DB::table( 'clicks' ), $id, gmdate( 'Y-m-d' ) ) );
		}
		return new WP_REST_Response( null, 204 );
	}

	/* ---------------- merchant API ---------------- */

	public static function shop() {
		$buttons   = Vizbl_Button_Buttons::all();
		$placement = Vizbl_Button_Storefront::saved_placement();
		$host      = wp_parse_url( home_url(), PHP_URL_HOST );
		return array(
			'id'        => Vizbl_Button_DB::shop_id(),
			'platform'  => 'woocommerce',
			'name'      => get_bloginfo( 'name' ),
			'domain'    => $host,
			'placement' => $placement,
			'brand'     => array( 'name' => VIZBL_BUTTON_BRAND, 'vendor' => VIZBL_BUTTON_VENDOR, 'domain' => VIZBL_BUTTON_DOMAIN, 'cabinet' => Vizbl_Button_Vizbl::cabinet_url() ),
			'counts'    => array( 'buttons' => count( $buttons ), 'active' => count( array_filter( $buttons, function ( $b ) { return 'active' === $b['status']; } ) ) ),
			'checklist' => array( 'installed' => true, 'button' => count( $buttons ) > 0, 'placed' => null !== $placement && ( 'floating' === $placement['mode'] || ! empty( $placement['confirmed'] ) ) ),
		);
	}

	public static function buttons() {
		global $wpdb;
		$since  = gmdate( 'Y-m-d', time() - 6 * DAY_IN_SECONDS );
		$clicks = array();
		foreach ( $wpdb->get_results( $wpdb->prepare( 'SELECT button_id, SUM(count) AS n FROM %i WHERE day >= %s GROUP BY button_id', Vizbl_Button_DB::table( 'clicks' ), $since ) ) as $r ) {
			$clicks[ $r->button_id ] = (int) $r->n;
		}
		$names = array();
		foreach ( Vizbl_Button_Connections::all() as $c ) {
			$names[ $c['id'] ] = $c['name'];
		}
		return array(
			'items' => array_map(
				function ( $b ) use ( $clicks, $names ) {
					return Vizbl_Button_Buttons::to_form( $b ) + array(
						'connection_name' => $b['connection_id'] && isset( $names[ $b['connection_id'] ] ) ? $names[ $b['connection_id'] ] : null,
						'clicks7'         => isset( $clicks[ $b['id'] ] ) ? $clicks[ $b['id'] ] : 0,
					);
				},
				Vizbl_Button_Buttons::all()
			),
		);
	}

	public static function create_button( WP_REST_Request $req ) {
		$b = Vizbl_Button_Buttons::create( Vizbl_Button_Buttons::validate( self::body( $req ) ) );
		return self::json( Vizbl_Button_Buttons::to_form( $b ), 201 );
	}

	public static function button( WP_REST_Request $req ) {
		return Vizbl_Button_Buttons::to_form( Vizbl_Button_Buttons::get( $req['id'] ) );
	}

	public static function update_button( WP_REST_Request $req ) {
		$existing = Vizbl_Button_Buttons::get( $req['id'] );
		return Vizbl_Button_Buttons::to_form( Vizbl_Button_Buttons::update( $existing['id'], Vizbl_Button_Buttons::validate( self::body( $req ), $existing['action'] ) ) );
	}

	public static function button_status( WP_REST_Request $req ) {
		$b = self::body( $req );
		$s = isset( $b['status'] ) ? $b['status'] : '';
		if ( 'active' !== $s && 'hidden' !== $s ) {
			throw Vizbl_Button_Error::invalid( 'status must be active or hidden' );
		}
		Vizbl_Button_Buttons::set_status( $req['id'], $s );
		return array( 'ok' => true );
	}

	public static function delete_button( WP_REST_Request $req ) {
		Vizbl_Button_Buttons::delete( $req['id'] );
		return array( 'ok' => true );
	}

	public static function reorder( WP_REST_Request $req ) {
		$b   = self::body( $req );
		$ids = isset( $b['ids'] ) && is_array( $b['ids'] ) ? $b['ids'] : null;
		$own = array_map( function ( $x ) { return $x['id']; }, Vizbl_Button_Buttons::all() );
		if ( ! $ids || count( $ids ) !== count( $own ) || array_diff( $own, $ids ) ) {
			throw Vizbl_Button_Error::invalid( 'ids must list every button exactly once' );
		}
		Vizbl_Button_Buttons::reorder( $ids );
		return array( 'ok' => true );
	}

	/** The placement the merchant chose; null until they choose, while the buttons float (VZ-2300). */
	public static function placement() {
		return array( 'platform' => 'woocommerce', 'placement' => Vizbl_Button_Storefront::saved_placement() );
	}

	public static function theme() {
		$state = self::placement();
		return Vizbl_Button_Storefront::theme_report( $state['placement'] );
	}

	public static function save_placement( WP_REST_Request $req ) {
		$b    = self::body( $req );
		$mode = isset( $b['mode'] ) ? $b['mode'] : '';
		if ( ! in_array( $mode, Vizbl_Button_Storefront::PLACEMENT_MODES, true ) ) {
			throw Vizbl_Button_Error::invalid( esc_html( 'mode must be ' . implode( ', ', Vizbl_Button_Storefront::PLACEMENT_MODES ) ) );
		}
		$selector = isset( $b['selector'] ) && is_string( $b['selector'] ) ? trim( $b['selector'] ) : '';
		if ( $selector && ( strlen( $selector ) > 200 || preg_match( '/[<>{}]/', $selector ) ) ) {
			throw Vizbl_Button_Error::invalid( 'selector looks invalid' );
		}
		$placement = array( 'mode' => $mode );
		if ( $selector ) {
			$placement['selector'] = $selector;
		}
		if ( ! empty( $b['confirmed'] ) ) {
			$placement['confirmed'] = true;
		}
		$s              = Vizbl_Button_DB::settings();
		$s['placement'] = $placement;
		Vizbl_Button_DB::save_settings( $s );
		return array( 'placement' => $placement );
	}

	public static function connections() {
		return array( 'items' => Vizbl_Button_Connections::all() );
	}

	public static function create_connection( WP_REST_Request $req ) {
		$b    = self::body( $req );
		$name = isset( $b['name'] ) && is_string( $b['name'] ) ? trim( $b['name'] ) : '';
		if ( '' === $name || strlen( $name ) > 80 ) {
			throw Vizbl_Button_Error::invalid( 'name is required' );
		}
		$scopes   = array_values( array_intersect( isset( $b['scopes'] ) && is_array( $b['scopes'] ) ? $b['scopes'] : array(), Vizbl_Button_Connections::SCOPES ) );
		$declared = array();
		foreach ( preg_split( '/\R/', isset( $b['keys'] ) && is_string( $b['keys'] ) ? $b['keys'] : '' ) as $line ) {
			$line = trim( $line );
			if ( '' === $line ) {
				continue;
			}
			if ( ! preg_match( '/^([a-z][a-z0-9_]{0,31})\.([a-z][a-z0-9_]{0,31})\s*\((shop|product|variant)\)\s*(public)?$/', $line, $m ) ) {
				throw Vizbl_Button_Error::invalid( '"' . $line . '" — use namespace.key (owner), e.g. reviews.score (product) public' ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped -- becomes a JSON error message, never printed as HTML.
			}
			$declared[] = array( 'namespace' => $m[1], 'key' => $m[2], 'owner' => $m[3], 'type' => 'string', 'public' => ! empty( $m[4] ) );
		}
		if ( $declared && ! in_array( 'data:write', $scopes, true ) ) {
			$scopes[] = 'data:write';
		}
		$webhook = isset( $b['webhook_url'] ) && is_string( $b['webhook_url'] ) && '' !== trim( $b['webhook_url'] ) ? trim( $b['webhook_url'] ) : null;
		if ( in_array( 'events:subscribe', $scopes, true ) && ! $webhook ) {
			throw Vizbl_Button_Error::invalid( 'a webhook URL is required to receive events' );
		}
		$c = Vizbl_Button_Connections::create( $name, $scopes, $declared, $webhook );
		return self::json( array( 'id' => $c['connection']['id'], 'key' => $c['key'], 'webhook_secret' => $c['webhook_secret'] ), 201 );
	}

	public static function connection( WP_REST_Request $req ) {
		$c       = Vizbl_Button_Connections::get( $req['id'] );
		$buttons = array_values( array_filter( Vizbl_Button_Buttons::all(), function ( $b ) use ( $c ) { return $b['connection_id'] === $c['id']; } ) );
		return $c + array(
			'buttons' => array_map( function ( $b ) { return array( 'id' => $b['id'], 'label' => $b['label'], 'status' => $b['status'] ); }, $buttons ),
		);
	}

	public static function revoke( WP_REST_Request $req ) {
		$b = self::body( $req );
		Vizbl_Button_Connections::revoke( $req['id'], isset( $b['clear_data'] ) && true === $b['clear_data'] );
		return array( 'ok' => true );
	}

	public static function rotate( WP_REST_Request $req ) {
		return self::json( array( 'key' => Vizbl_Button_Connections::rotate( $req['id'] ) ) );
	}

	public static function test_event( WP_REST_Request $req ) {
		$c = Vizbl_Button_Connections::get( $req['id'] );
		if ( ! $c['webhook_url'] ) {
			throw Vizbl_Button_Error::invalid( 'this connection has no webhook URL' );
		}
		Vizbl_Button_Events::enqueue( $c['id'], 'ping', array( 'connection_id' => $c['id'], 'test' => true ) );
		return array( 'queued' => true );
	}

	public static function connect_preview( WP_REST_Request $req ) {
		$b = self::body( $req );
		if ( ! isset( $b['preset_url'] ) || ! is_string( $b['preset_url'] ) ) {
			throw Vizbl_Button_Error::invalid( 'preset_url is required' );
		}
		return Vizbl_Button_Preset::preview( $b['preset_url'], isset( $b['state'] ) && is_string( $b['state'] ) ? $b['state'] : null );
	}

	public static function connect_approve( WP_REST_Request $req ) {
		$b = self::body( $req );
		if ( ! isset( $b['intent_id'] ) || ! is_string( $b['intent_id'] ) ) {
			throw Vizbl_Button_Error::invalid( 'intent_id is required' );
		}
		return Vizbl_Button_Preset::approve( $b['intent_id'] );
	}

	public static function presets() {
		return array( 'items' => Vizbl_Button_Buttons::builtin_presets() );
	}

	/** Collections (categories), tags and product types for the rule editor. */
	public static function facets() {
		$names = function ( $taxonomy ) {
			$t = get_terms( array( 'taxonomy' => $taxonomy, 'hide_empty' => true, 'fields' => 'names' ) );
			$t = is_array( $t ) ? array_map( 'html_entity_decode', $t ) : array();
			sort( $t );
			return array_values( array_unique( $t ) );
		};
		$types = array_keys( wc_get_product_types() );
		sort( $types );
		return array( 'collections' => $names( 'product_cat' ), 'tags' => $names( 'product_tag' ), 'product_types' => $types );
	}

	/** Products for the editor's preview picker. */
	public static function sample() {
		$page = Vizbl_Button_Catalog::page( null, 20 );
		return array(
			'items' => array_map(
				function ( $p ) {
					return array( 'id' => $p['id'], 'title' => $p['title'], 'variants' => array_map( function ( $v ) { return array( 'id' => $v['id'], 'title' => $v['title'] ); }, $p['variants'] ) );
				},
				$page['items']
			),
		);
	}

	public static function storefront_model( WP_REST_Request $req ) {
		$m = Vizbl_Button_PageModel::build( $req['id'] );
		if ( ! $m ) {
			throw Vizbl_Button_Error::not_found( 'product not found' );
		}
		return $m;
	}

	/* ---------------- Vizbl: keys, the account, products and links ---------------- */

	public static function vizbl() {
		$s       = Vizbl_Button_Vizbl::settings();
		$host    = wp_parse_url( home_url(), PHP_URL_HOST );
		$widgets = array();
		foreach ( Vizbl_Button_Buttons::all() as $b ) {
			if ( 'vizbl' !== $b['action']['type'] ) {
				continue;
			}
			$id        = Vizbl_Button_Vizbl::key_id( $b['action'] );
			$widgets[] = array( 'button_id' => $b['id'], 'name' => $b['name'], 'status' => $b['status'], 'key_id' => $id, 'has_key' => ! empty( $s['keys'][ $id ] ) );
		}
		return array( 'keys' => (object) $s['keys'], 'checks' => (object) $s['checks'], 'coverage' => Vizbl_Button_Vizbl::coverage(), 'widgets' => $widgets, 'domains' => Vizbl_Button_Vizbl::domains_for( $host ), 'host' => $host, 'connection' => Vizbl_Button_Store_Connection::state() );
	}

	public static function vizbl_connect_start() {
		return Vizbl_Button_Store_Connection::start();
	}

	public static function vizbl_sync() {
		Vizbl_Button_Store_Connection::sync();
		return Vizbl_Button_Store_Connection::state();
	}

	public static function vizbl_disconnect() {
		return Vizbl_Button_Store_Connection::disconnect();
	}

	public static function vizbl_store_products( WP_REST_Request $req ) {
		return Vizbl_Button_Store_Products::listing( $req->get_param( 'state' ), $req->get_param( 'kind' ), $req->get_param( 'q' ), $req->get_param( 'page' ) ? $req->get_param( 'page' ) : 1 );
	}

	/** VZ-2622: the account's 3D objects, for the model names on Products and the link dialog. */
	public static function vizbl_objects( WP_REST_Request $req ) {
		return Vizbl_Button_Store_Products::objects( $req->get_param( 'q' ), $req->get_param( 'page' ) ? $req->get_param( 'page' ) : 1, $req->get_param( 'product_type' ) );
	}

	public static function vizbl_billing() {
		return Vizbl_Button_Billing::offer();
	}

	public static function vizbl_store_products_summary() {
		return Vizbl_Button_Store_Products::summary();
	}

	public static function vizbl_link_active( WP_REST_Request $req ) {
		$b = self::body( $req );
		return Vizbl_Button_Store_Products::set_active( $req['id'], isset( $b['active'] ) ? $b['active'] : null );
	}

	public static function vizbl_link_product( WP_REST_Request $req ) {
		return Vizbl_Button_Store_Products::link_product( self::body( $req ) );
	}

	public static function vizbl_keys( WP_REST_Request $req ) {
		$b = self::body( $req );
		$r = Vizbl_Button_Vizbl::set_keys( isset( $b['keys'] ) ? $b['keys'] : array() );
		return array( 'keys' => (object) $r['keys'] );
	}

	public static function vizbl_check( WP_REST_Request $req ) {
		$b = self::body( $req );
		if ( empty( $b['key_id'] ) || ! is_string( $b['key_id'] ) ) {
			throw Vizbl_Button_Error::invalid( 'key_id is required' );
		}
		return Vizbl_Button_Vizbl::check_key( $b['key_id'] );
	}

	public static function catalog_fields() {
		return array( 'items' => Vizbl_Button_Vizbl::fields() );
	}

	/* ---------------- the assistant (class-assistant.php) ---------------- */

	public static function assistant_status() {
		return Vizbl_Button_Assistant::status();
	}

	public static function assistant_first_run() {
		return Vizbl_Button_Assistant::first_run();
	}

	public static function assistant_message( WP_REST_Request $req ) {
		$b = self::body( $req );
		return Vizbl_Button_Assistant::message( isset( $b['session_id'] ) ? $b['session_id'] : null, isset( $b['text'] ) ? $b['text'] : null );
	}

	public static function assistant_conversation( WP_REST_Request $req ) {
		return Vizbl_Button_Assistant::conversation( $req['id'] );
	}

	/** The assistant changes nothing in this store, so it leaves nothing to undo. */
	public static function assistant_undo() {
		throw Vizbl_Button_Error::not_found( 'nothing to undo' );
	}

	/** Nor does it draft anything to apply or discard. */
	public static function assistant_proposal() {
		throw Vizbl_Button_Error::not_found( 'proposal not found' );
	}
}

/** array_is_list() arrived in PHP 8.1. */
function vizbl_button_is_list( $a ) {
	return is_array( $a ) && array_keys( $a ) === range( 0, count( $a ) - 1 );
}
