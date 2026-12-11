<?php
defined( 'ABSPATH' ) || exit;
// phpcs:disable WordPress.DB.DirectDatabaseQuery -- Vizbl Button keeps its own tables (buttons, connections, events, clicks); post meta and options are read by prefix.

/**
 * Events to connected services (spec 6), like Cloud's events.ts: product.created|updated|deleted,
 * connection.revoked, ping. Body {id, type, shop, occurred_at, data}; header
 * X-Buttonaut-Signature: t=<unix>,v1=<hex HMAC-SHA256(secret, "<t>.<body>")>.
 * Delivered by Action Scheduler (bundled with WooCommerce), 5 attempts with back-off.
 */
class Vizbl_Button_Events {
	const MAX_ATTEMPTS = 5;
	const HOOK         = 'vizbl_button_deliver_event';

	/** @var array<string, bool> one event per product and type per request */
	private static $seen = array();

	public static function init() {
		add_action( self::HOOK, array( __CLASS__, 'deliver' ) );
		add_action( 'woocommerce_new_product', function ( $id ) { self::product( 'product.created', $id ); } );
		add_action( 'woocommerce_update_product', function ( $id ) { self::product( 'product.updated', $id ); } );
		add_action(
			'before_delete_post',
			function ( $id ) {
				if ( 'product' === get_post_type( $id ) ) {
					self::product( 'product.deleted', $id );
				}
			}
		);
	}

	public static function sign( $secret, $body, $t ) {
		return 't=' . $t . ',v1=' . hash_hmac( 'sha256', $t . '.' . $body, (string) $secret );
	}

	private static function subscribers() {
		return array_filter(
			Vizbl_Button_Connections::all(),
			function ( $c ) {
				return in_array( 'events:subscribe', $c['scopes'], true ) && $c['webhook_url'];
			}
		);
	}

	public static function product( $type, $product_id ) {
		$k = $type . ':' . $product_id;
		if ( isset( self::$seen[ $k ] ) ) {
			return;
		}
		self::$seen[ $k ] = true;
		foreach ( self::subscribers() as $c ) {
			self::enqueue( $c['id'], $type, array( 'product_id' => (string) $product_id ) );
		}
	}

	public static function enqueue( $connection_id, $type, $data ) {
		global $wpdb;
		$wpdb->insert(
			Vizbl_Button_DB::table( 'events' ),
			array( 'connection_id' => $connection_id, 'type' => $type, 'payload' => wp_json_encode( $data ), 'status' => 'pending', 'attempts' => 0, 'created_at' => Vizbl_Button_DB::now() )
		);
		$id = (int) $wpdb->insert_id;
		if ( function_exists( 'as_enqueue_async_action' ) ) {
			as_enqueue_async_action( self::HOOK, array( $id ), 'vizbl-button' );
		}
		return $id;
	}

	public static function deliver( $event_id ) {
		global $wpdb;
		$t  = Vizbl_Button_DB::table( 'events' );
		$ev = $wpdb->get_row( $wpdb->prepare( "SELECT * FROM %i WHERE id = %d AND status = 'pending'", $t, $event_id ) );
		if ( ! $ev ) {
			return;
		}
		$conn = $wpdb->get_row( $wpdb->prepare( 'SELECT webhook_url, webhook_secret, status FROM %i WHERE id = %s', Vizbl_Button_DB::table( 'connections' ), $ev->connection_id ) );
		// Only "connection.revoked" still goes to a revoked connection.
		if ( ! $conn || ! $conn->webhook_url || ( 'revoked' === $conn->status && 'connection.revoked' !== $ev->type ) ) {
			$wpdb->update( $t, array( 'status' => 'dropped' ), array( 'id' => $ev->id ) );
			return;
		}
		$body = wp_json_encode(
			array(
				'id'          => (string) $ev->id,
				'type'        => $ev->type,
				'shop'        => wp_parse_url( home_url(), PHP_URL_HOST ),
				'occurred_at' => gmdate( 'c', strtotime( $ev->created_at . ' UTC' ) ),
				'data'        => json_decode( $ev->payload, true ),
			)
		);
		$r  = wp_safe_remote_post(
			$conn->webhook_url,
			array(
				'timeout'     => 10,
				'redirection' => 0,
				'headers'     => array( 'content-type' => 'application/json', 'x-buttonaut-event' => $ev->type, 'X-Buttonaut-Signature' => self::sign( $conn->webhook_secret, $body, time() ) ),
				'body'        => $body,
			)
		);
		$ok = ! is_wp_error( $r ) && (int) wp_remote_retrieve_response_code( $r ) >= 200 && (int) wp_remote_retrieve_response_code( $r ) < 300;
		if ( $ok ) {
			$wpdb->update( $t, array( 'status' => 'delivered', 'attempts' => $ev->attempts + 1, 'delivered_at' => Vizbl_Button_DB::now() ), array( 'id' => $ev->id ) );
			return;
		}
		$attempts = (int) $ev->attempts + 1;
		if ( $attempts >= self::MAX_ATTEMPTS ) {
			$wpdb->update( $t, array( 'status' => 'failed', 'attempts' => $attempts ), array( 'id' => $ev->id ) );
			return;
		}
		$wpdb->update( $t, array( 'attempts' => $attempts ), array( 'id' => $ev->id ) );
		if ( function_exists( 'as_schedule_single_action' ) ) {
			as_schedule_single_action( time() + 60 * ( 2 ** $attempts ), self::HOOK, array( (int) $ev->id ), 'vizbl-button' );
		}
	}
}
