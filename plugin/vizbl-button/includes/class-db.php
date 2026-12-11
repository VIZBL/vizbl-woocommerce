<?php
defined( 'ABSPATH' ) || exit;
// phpcs:disable WordPress.DB.DirectDatabaseQuery -- Vizbl Button keeps its own tables (buttons, connections, events, clicks); post meta and options are read by prefix.

/**
 * Tables. Data values of connected services are post meta "_vizbl_button_{namespace}.{key}"
 * on products and variations, and options "vizbl_button_data_{namespace}.{key}" for the shop;
 * a namespace belongs to exactly one connection, so ownership follows from the name.
 */
class Vizbl_Button_DB {
	const SCHEMA = 2;

	public static function table( $name ) {
		global $wpdb;
		return $wpdb->prefix . 'vizbl_button_' . $name;
	}

	public static function install() {
		global $wpdb;
		require_once ABSPATH . 'wp-admin/includes/upgrade.php';
		$c = $wpdb->get_charset_collate();
		dbDelta(
			'CREATE TABLE ' . self::table( 'buttons' ) . " (
  id char(36) NOT NULL,
  connection_id char(36) NULL,
  name varchar(80) NOT NULL,
  label varchar(60) NOT NULL,
  action longtext NOT NULL,
  required longtext NOT NULL,
  rule longtext NOT NULL,
  style longtext NOT NULL,
  position int NOT NULL DEFAULT 0,
  status varchar(10) NOT NULL DEFAULT 'active',
  created_at datetime NOT NULL,
  updated_at datetime NOT NULL,
  PRIMARY KEY  (id)
) $c;"
		);
		dbDelta(
			'CREATE TABLE ' . self::table( 'connections' ) . " (
  id char(36) NOT NULL,
  name varchar(80) NOT NULL,
  publisher_domain varchar(255) NULL,
  scopes longtext NOT NULL,
  declared_keys longtext NOT NULL,
  webhook_url varchar(2048) NULL,
  webhook_secret varchar(80) NULL,
  key_hash char(64) NOT NULL,
  key_last4 char(4) NOT NULL,
  status varchar(10) NOT NULL DEFAULT 'active',
  created_at datetime NOT NULL,
  revoked_at datetime NULL,
  last_request_at datetime NULL,
  PRIMARY KEY  (id),
  KEY key_hash (key_hash)
) $c;"
		);
		dbDelta(
			'CREATE TABLE ' . self::table( 'namespaces' ) . " (
  namespace varchar(32) NOT NULL,
  connection_id char(36) NOT NULL,
  PRIMARY KEY  (namespace)
) $c;"
		);
		dbDelta(
			'CREATE TABLE ' . self::table( 'clicks' ) . " (
  button_id char(36) NOT NULL,
  day date NOT NULL,
  count int NOT NULL DEFAULT 0,
  PRIMARY KEY  (button_id,day)
) $c;"
		);
		dbDelta(
			'CREATE TABLE ' . self::table( 'events' ) . " (
  id bigint unsigned NOT NULL AUTO_INCREMENT,
  connection_id char(36) NOT NULL,
  type varchar(40) NOT NULL,
  payload longtext NOT NULL,
  status varchar(12) NOT NULL DEFAULT 'pending',
  attempts int NOT NULL DEFAULT 0,
  created_at datetime NOT NULL,
  delivered_at datetime NULL,
  PRIMARY KEY  (id),
  KEY connection_id (connection_id)
) $c;"
		);
		if ( ! get_option( 'vizbl_button_pepper' ) ) {
			// Connection keys are stored as HMAC-SHA256 with this pepper (never the key itself).
			add_option( 'vizbl_button_pepper', bin2hex( random_bytes( 32 ) ), '', 'no' );
		}
		update_option( 'vizbl_button_schema', self::SCHEMA, 'no' );
	}

	public static function maybe_upgrade() {
		if ( (int) get_option( 'vizbl_button_schema' ) < self::SCHEMA ) {
			self::install();
		}
	}

	public static function now() {
		return gmdate( 'Y-m-d H:i:s' );
	}

	/** The store's id in the admin API: a UUID like Cloud's shop ids, made once and kept. */
	public static function shop_id() {
		$id = get_option( 'vizbl_button_shop_id' );
		if ( ! is_string( $id ) || '' === $id ) {
			$id = wp_generate_uuid4();
			update_option( 'vizbl_button_shop_id', $id, 'no' );
		}
		return $id;
	}

	public static function settings() {
		$s = get_option( 'vizbl_button_settings', array() );
		return is_array( $s ) ? $s : array();
	}

	public static function save_settings( $s ) {
		update_option( 'vizbl_button_settings', $s, 'no' );
	}
}
