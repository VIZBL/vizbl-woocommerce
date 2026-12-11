<?php
defined( 'ABSPATH' ) || exit;
// phpcs:disable WordPress.DB.DirectDatabaseQuery -- Vizbl Button keeps its own tables (buttons, connections, events, clicks); post meta and options are read by prefix.

/**
 * Connections (spec 6): a service's key is "bna_live_" + 32 random bytes, shown once and stored
 * as HMAC-SHA256 with a site pepper. A namespace has one writer.
 */
class Vizbl_Button_Connections {
	const SCOPES = array( 'products:read', 'data:write', 'events:subscribe' );
	const PREFIX = 'bna_live_';

	private static function hash_key( $key ) {
		return hash_hmac( 'sha256', $key, (string) get_option( 'vizbl_button_pepper' ) );
	}

	private static function b64url( $bytes ) {
		return rtrim( strtr( base64_encode( $bytes ), '+/', '-_' ), '=' ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_encode
	}

	private static function row( $r ) {
		return array(
			'id'               => $r->id,
			'name'             => $r->name,
			'publisher_domain' => $r->publisher_domain,
			'scopes'           => json_decode( $r->scopes, true ),
			'declared_keys'    => json_decode( $r->declared_keys, true ),
			'webhook_url'      => $r->webhook_url,
			'key_last4'        => $r->key_last4,
			'status'           => $r->status,
			'created_at'       => $r->created_at,
			'last_request_at'  => $r->last_request_at,
		);
	}

	/** @return array{connection: array, key: string, webhook_secret: ?string} */
	public static function create( $name, $scopes, $declared, $webhook_url = null, $publisher = null ) {
		global $wpdb;
		$bad = array_diff( $scopes, self::SCOPES );
		if ( $bad || empty( $scopes ) ) {
			throw Vizbl_Button_Error::invalid( 'invalid scopes: ' . ( $bad ? implode( ', ', $bad ) : '(none)' ) ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped -- becomes a JSON error message, never printed as HTML.
		}
		if ( $webhook_url && ! preg_match( '#^https://#', $webhook_url ) ) {
			throw Vizbl_Button_Error::invalid( 'webhook_url must be https' );
		}
		$namespaces = array_values( array_unique( array_map( function ( $d ) { return $d['namespace']; }, $declared ) ) );
		if ( in_array( Vizbl_Button_Vizbl::NS, $namespaces, true ) ) {
			throw Vizbl_Button_Error::invalid( 'namespace ' . Vizbl_Button_Vizbl::NS . " is reserved for Vizbl's own values" ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped -- becomes a JSON error message, never printed as HTML.
		}
		if ( $namespaces ) {
			$in    = implode( ',', array_fill( 0, count( $namespaces ), '%s' ) );
			// phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.PreparedSQLPlaceholders.UnfinishedPrepare -- $in is only "%s" placeholders, one per namespace.
			$taken = $wpdb->get_col( $wpdb->prepare( "SELECT namespace FROM %i WHERE namespace IN ($in)", array_merge( array( Vizbl_Button_DB::table( 'namespaces' ) ), $namespaces ) ) );
			if ( $taken ) {
				throw Vizbl_Button_Error::conflict( 'namespace already used by another connection: ' . implode( ', ', $taken ) ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped -- becomes a JSON error message, never printed as HTML.
			}
		}
		$key    = self::PREFIX . self::b64url( random_bytes( 32 ) );
		$secret = $webhook_url ? 'whsec_' . self::b64url( random_bytes( 24 ) ) : null;
		$id     = wp_generate_uuid4();
		$wpdb->insert(
			Vizbl_Button_DB::table( 'connections' ),
			array(
				'id'               => $id,
				'name'             => $name,
				'publisher_domain' => $publisher,
				'scopes'           => wp_json_encode( array_values( $scopes ) ),
				'declared_keys'    => wp_json_encode( array_values( $declared ) ),
				'webhook_url'      => $webhook_url,
				'webhook_secret'   => $secret,
				'key_hash'         => self::hash_key( $key ),
				'key_last4'        => substr( $key, -4 ),
				'status'           => 'active',
				'created_at'       => Vizbl_Button_DB::now(),
			)
		);
		foreach ( $namespaces as $ns ) {
			$wpdb->insert( Vizbl_Button_DB::table( 'namespaces' ), array( 'namespace' => $ns, 'connection_id' => $id ) );
		}
		return array( 'connection' => self::get( $id ), 'key' => $key, 'webhook_secret' => $secret );
	}

	public static function get( $id ) {
		global $wpdb;
		$r = $wpdb->get_row( $wpdb->prepare( 'SELECT * FROM %i WHERE id = %s', Vizbl_Button_DB::table( 'connections' ), $id ) );
		if ( ! $r ) {
			throw Vizbl_Button_Error::not_found( 'connection not found' );
		}
		return self::row( $r );
	}

	public static function all() {
		global $wpdb;
		$rows = $wpdb->get_results( $wpdb->prepare( "SELECT * FROM %i WHERE status <> 'revoked' ORDER BY created_at", Vizbl_Button_DB::table( 'connections' ) ) );
		return array_map( array( __CLASS__, 'row' ), $rows );
	}

	/** The connection for a presented key, or null. Constant-time compare on the hash. */
	public static function authenticate( $key ) {
		global $wpdb;
		if ( ! is_string( $key ) || 0 !== strpos( $key, self::PREFIX ) || strlen( $key ) > 100 ) {
			return null;
		}
		$hash = self::hash_key( $key );
		$r    = $wpdb->get_row( $wpdb->prepare( "SELECT * FROM %i WHERE key_hash = %s AND status = 'active'", Vizbl_Button_DB::table( 'connections' ), $hash ) );
		if ( ! $r || ! hash_equals( $r->key_hash, $hash ) ) {
			return null;
		}
		$wpdb->update( Vizbl_Button_DB::table( 'connections' ), array( 'last_request_at' => Vizbl_Button_DB::now() ), array( 'id' => $r->id ) );
		return self::row( $r );
	}

	public static function revoke( $id, $clear_data = false ) {
		global $wpdb;
		$c = self::get( $id );
		if ( $clear_data ) {
			Vizbl_Button_Data::clear_connection( $c );
		}
		$wpdb->update( Vizbl_Button_DB::table( 'connections' ), array( 'status' => 'revoked', 'revoked_at' => Vizbl_Button_DB::now() ), array( 'id' => $id ) );
		if ( $c['webhook_url'] ) {
			Vizbl_Button_Events::enqueue( $id, 'connection.revoked', array( 'connection_id' => $id ) );
		}
		$wpdb->delete( Vizbl_Button_DB::table( 'namespaces' ), array( 'connection_id' => $id ) );
		$wpdb->delete( Vizbl_Button_DB::table( 'buttons' ), array( 'connection_id' => $id ) );
	}

	/** A fresh key; the old one stops working at once. */
	public static function rotate( $id ) {
		global $wpdb;
		self::get( $id );
		$key = self::PREFIX . self::b64url( random_bytes( 32 ) );
		$wpdb->update( Vizbl_Button_DB::table( 'connections' ), array( 'key_hash' => self::hash_key( $key ), 'key_last4' => substr( $key, -4 ) ), array( 'id' => $id ) );
		return $key;
	}

	public static function secret( $id ) {
		global $wpdb;
		return $wpdb->get_var( $wpdb->prepare( 'SELECT webhook_secret FROM %i WHERE id = %s', Vizbl_Button_DB::table( 'connections' ), $id ) );
	}
}
