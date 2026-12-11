<?php
defined( 'ABSPATH' ) || exit;
// phpcs:disable WordPress.DB.DirectDatabaseQuery -- Vizbl Button keeps its own tables (buttons, connections, events, clicks); post meta and options are read by prefix.

/** Buttons: the editor's validation (same as Cloud's validateButtonForm), storage, rules. */
class Vizbl_Button_Buttons {
	const LOOKS            = array( 'primary', 'secondary', 'link', 'custom' );
	const WIDTHS           = array( 'full', 'auto' );
	/** The custom look's corner shapes (Cloud: BUTTON_CORNERS). */
	const CORNERS = array( 'square', 'rounded', 'pill', 'custom' );
	const CSS_MAX = 4000;
	/** A color as storefronts take it, #rrggbb (Cloud: schemas/custom-style.ts). */
	const HEX_COLOR = '/^#[0-9a-fA-F]{6}$/';
	/** An icon of the merchant's own: a small PNG as a data URL (Cloud: ButtonIconSchema). */
	const ICON_SRC_MAX = 16000;
	/** A PNG file starts with the same eight bytes, which base64 writes as "iVBORw0KGgo". */
	const PNG_DATA_URL = '/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+\/]*={0,2}$/';
	/**
	 * Widgets no button is made of unasked. AI Try-On opens for one zone of the body, which only the merchant can
	 * name. The 3D viewer opens the model 3D & AR opens, without AR, on the same link, so a product would show
	 * both (decision of 27.11.2026).
	 */
	const WIDGETS_WITHOUT_DEFAULT = array( 'try-on', 'model-viewer' );
	const DEFAULT_ID_NAMESPACE   = 'vizbl-button-default:';

	/* ---------------- validation ---------------- */

	private static function text_field( $raw, $field ) {
		if ( ! is_string( $raw ) || '' === trim( $raw ) ) {
			throw Vizbl_Button_Error::invalid( $field . ' is required' ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped -- becomes a JSON error message, never printed as HTML.
		}
		try {
			return Vizbl_Button_Template::parse_text( trim( $raw ) );
		} catch ( Vizbl_Button_Error $e ) {
			throw Vizbl_Button_Error::invalid( $field . ': ' . $e->getMessage() ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped -- becomes a JSON error message, never printed as HTML.
		}
	}

	private static function is_value_path( $p ) {
		return 0 === strpos( $p, 'data.' ) || preg_match( '/^(product|variant)\.fields\.[^.]+\.[^.]+$/', $p );
	}

	/** https URL, a store path, mailto:/tel: for links, or one data/field placeholder. */
	private static function url_field( $raw, $field, $contact = false ) {
		$parts = self::text_field( $raw, $field );
		$head  = $parts[0];
		if ( 1 === count( $parts ) && is_array( $head ) && self::is_value_path( $head['p'] ) ) {
			return $parts;
		}
		if ( $contact && is_string( $head ) && preg_match( '/^(mailto|tel):[^\s{]/i', $head ) ) {
			return $parts;
		}
		if ( ! is_string( $head ) || ! ( preg_match( '#^https://[^\s/]#i', $head ) || preg_match( '#^/(?!/)#', $head ) ) ) {
			throw Vizbl_Button_Error::invalid( $field . ' must start with https:// or / (a page of your store)' . ( $contact ? ', mailto: or tel:' : '' ) . ', or be a single {{ data.… }} or {{ product.fields.… }} value' ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped -- becomes a JSON error message, never printed as HTML.
		}
		return $parts;
	}

	private static function names( $v, $field ) {
		if ( null === $v ) {
			return null;
		}
		if ( ! is_array( $v ) || count( $v ) > 20 ) {
			throw Vizbl_Button_Error::invalid( $field . ' must be a list of up to 20 names' ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped -- becomes a JSON error message, never printed as HTML.
		}
		$out = array();
		foreach ( $v as $x ) {
			if ( ! is_string( $x ) || '' === trim( $x ) || strlen( $x ) > 100 ) {
				throw Vizbl_Button_Error::invalid( $field . ' must be a list of up to 20 names' ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped -- becomes a JSON error message, never printed as HTML.
			}
			$out[] = trim( $x );
		}
		return array_values( array_unique( $out ) );
	}

	public static function conditions( $rule ) {
		return count( isset( $rule['collections'] ) ? (array) $rule['collections'] : array() )
			+ count( isset( $rule['tags'] ) ? (array) $rule['tags'] : array() )
			+ count( isset( $rule['product_types'] ) ? (array) $rule['product_types'] : array() );
	}

	public static function required_for( $action ) {
		// Whether a Vizbl button shows is the Vizbl backend's to say: the page has no value to wait for.
		if ( 'widget' === $action['type'] || 'vizbl' === $action['type'] ) {
			return array();
		}
		$out = array();
		foreach ( $action['url'] as $p ) {
			if ( is_array( $p ) && self::is_value_path( $p['p'] ) ) {
				$out[ $p['p'] ] = true;
			}
		}
		return array_keys( $out );
	}

	/** The editor form → stored columns. Widget actions come only from connections. */
	public static function validate( $f, $existing_action = null ) {
		if ( ! is_array( $f ) ) {
			throw Vizbl_Button_Error::invalid( 'body must be an object' );
		}
		$name  = isset( $f['name'] ) && is_string( $f['name'] ) ? trim( $f['name'] ) : '';
		$label = isset( $f['label'] ) && is_string( $f['label'] ) ? trim( $f['label'] ) : '';
		if ( '' === $name || strlen( $name ) > 80 ) {
			throw Vizbl_Button_Error::invalid( 'name is required (up to 80 characters)' );
		}
		if ( '' === $label || mb_strlen( $label ) > 60 ) {
			throw Vizbl_Button_Error::invalid( 'label is required (up to 60 characters)' );
		}
		$a = isset( $f['action'] ) ? $f['action'] : null;
		if ( $existing_action && 'widget' === $existing_action['type'] ) {
			if ( is_array( $a ) && isset( $a['type'] ) && 'widget' !== $a['type'] ) {
				throw Vizbl_Button_Error::invalid( 'this button is configured by its connection; only label, style and visibility can change' );
			}
			$action = $existing_action;
		} else {
			if ( ! is_array( $a ) ) {
				throw Vizbl_Button_Error::invalid( 'action is required' );
			}
			$type = isset( $a['type'] ) ? $a['type'] : '';
			if ( 'page' === $type ) {
				if ( isset( $a['size'] ) && ! in_array( $a['size'], array( 'large', 'medium', 'fullscreen' ), true ) ) {
					throw Vizbl_Button_Error::invalid( 'size must be large, medium or fullscreen' );
				}
				if ( isset( $a['open'] ) && ! in_array( $a['open'], array( 'window', 'tab' ), true ) ) {
					throw Vizbl_Button_Error::invalid( 'open must be window or tab' );
				}
				$action = array_filter(
					array(
						'type'  => 'page',
						'url'   => self::url_field( isset( $a['url'] ) ? $a['url'] : null, 'URL' ),
						'title' => isset( $a['title'] ) && is_string( $a['title'] ) && '' !== trim( $a['title'] ) ? substr( trim( $a['title'] ), 0, 80 ) : null,
						'size'  => isset( $a['size'] ) ? $a['size'] : null,
						'open'  => isset( $a['open'] ) ? $a['open'] : null,
					),
					array( __CLASS__, 'not_null' )
				);
			} elseif ( 'file' === $type ) {
				$action = array_filter(
					array(
						'type'     => 'file',
						'url'      => self::url_field( isset( $a['url'] ) ? $a['url'] : null, 'File URL' ),
						'filename' => isset( $a['filename'] ) && is_string( $a['filename'] ) && '' !== trim( $a['filename'] ) ? self::text_field( $a['filename'], 'File name' ) : null,
					),
					array( __CLASS__, 'not_null' )
				);
			} elseif ( 'link' === $type ) {
				if ( isset( $a['target'] ) && ! in_array( $a['target'], array( '_self', '_blank' ), true ) ) {
					throw Vizbl_Button_Error::invalid( 'target must be _self or _blank' );
				}
				$action = array_filter(
					array(
						'type'   => 'link',
						'url'    => self::url_field( isset( $a['url'] ) ? $a['url'] : null, 'Link', true ),
						'target' => isset( $a['target'] ) ? $a['target'] : null,
					),
					array( __CLASS__, 'not_null' )
				);
			} elseif ( 'vizbl' === $type ) {
				$action = Vizbl_Button_Vizbl::validate_action( $a );
			} elseif ( 'widget' === $type ) {
				throw Vizbl_Button_Error::invalid( 'widget buttons are created by connecting a service (Presets → Import)' );
			} else {
				throw Vizbl_Button_Error::invalid( 'action must be vizbl, page, file or link' );
			}
		}

		$r    = isset( $f['rule'] ) && is_array( $f['rule'] ) ? $f['rule'] : array();
		$rule = array_filter(
			array(
				'collections'   => self::names( isset( $r['collections'] ) ? $r['collections'] : null, 'collections' ),
				'tags'          => self::names( isset( $r['tags'] ) ? $r['tags'] : null, 'tags' ),
				'product_types' => self::names( isset( $r['product_types'] ) ? $r['product_types'] : null, 'product types' ),
			),
			function ( $v ) {
				return ! empty( $v );
			}
		);
		if ( empty( $rule ) ) {
			$rule = array( 'all' => true );
		}
		$s     = isset( $f['style'] ) && is_array( $f['style'] ) ? $f['style'] : array();
		if ( isset( $s['look'] ) && ! in_array( $s['look'], self::LOOKS, true ) ) {
			throw Vizbl_Button_Error::invalid( 'look must be primary, secondary, link or custom' );
		}
		// The custom look keeps its colors, stored lowercase; any other look drops them.
		$custom = isset( $s['look'] ) && 'custom' === $s['look'] ? self::custom_style( isset( $s['custom'] ) ? $s['custom'] : null ) : null;
		$icon   = isset( $s['icon'] ) ? self::icon( $s['icon'] ) : null;
		if ( isset( $s['width'] ) && ! in_array( $s['width'], self::WIDTHS, true ) ) {
			throw Vizbl_Button_Error::invalid( 'width must be full or auto' );
		}
		$css = isset( $s['css'] ) ? self::custom_css( $s['css'] ) : null;
		$style = array_filter(
			array(
				'look'   => isset( $s['look'] ) ? $s['look'] : null,
				'custom' => $custom,
				'icon'   => $icon,
				'width'  => isset( $s['width'] ) ? $s['width'] : null,
				'css'    => $css,
			),
			array( __CLASS__, 'not_null' )
		);
		$out = array(
			'name'   => $name,
			'label'  => $label,
			'action' => $action,
			'rule'   => $rule,
			'style'  => $style,
		);
		if ( 'widget' !== $action['type'] ) {
			$out['required'] = self::required_for( $action );
		}
		return $out;
	}

	public static function not_null( $v ) {
		return null !== $v;
	}

	/**
	 * A button's own CSS, trimmed; empty means none. The storefront applies it to the element drawn as
	 * the button, so it must not load anything or break out of that rule: the same checks as Cloud's
	 * CustomCssSchema.
	 */
	private static function custom_css( $raw ) {
		if ( ! is_string( $raw ) ) {
			throw Vizbl_Button_Error::invalid( 'Custom CSS must be text' );
		}
		$css = trim( $raw );
		if ( '' === $css ) {
			return null;
		}
		if ( mb_strlen( $css ) > self::CSS_MAX ) {
			throw Vizbl_Button_Error::invalid( esc_html( 'Custom CSS: up to ' . self::CSS_MAX . ' characters' ) );
		}
		if ( preg_match( '/[<\\\\]|@import|url\s*\(|expression\s*\(|javascript:|behavior\s*:|-moz-binding/i', $css ) ) {
			throw Vizbl_Button_Error::invalid( 'Custom CSS cannot load files or use url(), @import, escapes or "<"' );
		}
		$depth = 0;
		foreach ( str_split( $css ) as $ch ) {
			if ( '{' === $ch ) {
				++$depth;
			} elseif ( '}' === $ch && --$depth < 0 ) {
				break;
			}
		}
		if ( 0 !== $depth ) {
			throw Vizbl_Button_Error::invalid( 'Custom CSS: braces do not match' );
		}
		return $css;
	}

	/**
	 * The custom look's colors (stored lowercase), corners (a radius only with custom ones), text size
	 * and padding, checked like Cloud's ButtonCustomStyleSchema; sizes are whole CSS pixels.
	 */
	private static function custom_style( $c ) {
		if ( ! is_array( $c ) ) {
			throw Vizbl_Button_Error::invalid( 'custom: the custom look needs its background, text and corners' );
		}
		$background = self::color( $c, 'background' );
		if ( null === $background ) {
			throw Vizbl_Button_Error::invalid( 'custom.background must be a color like #1ebb26' );
		}
		$text = self::color( $c, 'text' );
		if ( null === $text ) {
			throw Vizbl_Button_Error::invalid( 'custom.text must be a color like #1ebb26' );
		}
		if ( ! isset( $c['corners'] ) || ! in_array( $c['corners'], self::CORNERS, true ) ) {
			throw Vizbl_Button_Error::invalid( 'custom.corners must be square, rounded, pill or custom' );
		}
		$out = array( 'background' => $background, 'text' => $text, 'corners' => $c['corners'] );
		if ( 'custom' === $c['corners'] ) {
			if ( ! isset( $c['radius'] ) ) {
				throw Vizbl_Button_Error::invalid( 'custom.radius: custom corners need their radius' );
			}
			if ( ! self::whole( $c['radius'], 0, 32 ) ) {
				throw Vizbl_Button_Error::invalid( 'custom.radius must be a whole number from 0 to 32' );
			}
			$out['radius'] = $c['radius'];
		}
		if ( isset( $c['font_size'] ) ) {
			if ( ! self::whole( $c['font_size'], 12, 24 ) ) {
				throw Vizbl_Button_Error::invalid( 'custom.font_size must be a whole number from 12 to 24' );
			}
			$out['font_size'] = $c['font_size'];
		}
		if ( isset( $c['padding'] ) ) {
			$p = $c['padding'];
			if ( ! is_array( $p ) || ! isset( $p['y'], $p['x'] ) ) {
				throw Vizbl_Button_Error::invalid( 'custom.padding must be an object with y and x' );
			}
			if ( ! self::whole( $p['y'], 4, 24 ) ) {
				throw Vizbl_Button_Error::invalid( 'custom.padding.y must be a whole number from 4 to 24' );
			}
			if ( ! self::whole( $p['x'], 8, 48 ) ) {
				throw Vizbl_Button_Error::invalid( 'custom.padding.x must be a whole number from 8 to 48' );
			}
			$out['padding'] = array( 'y' => $p['y'], 'x' => $p['x'] );
		}
		return $out;
	}

	/** A color of the custom look, lowercase, or null when it is not #rrggbb. */
	private static function color( $c, $key ) {
		$color = isset( $c[ $key ] ) && is_string( $c[ $key ] ) ? trim( $c[ $key ] ) : '';
		return preg_match( self::HEX_COLOR, $color ) ? strtolower( $color ) : null;
	}

	private static function whole( $v, $min, $max ) {
		return is_int( $v ) && $v >= $min && $v <= $max;
	}

	/** The icon before the text: the built-in 3D cube, or a small PNG as a data URL (Cloud: ButtonIconSchema). */
	private static function icon( $i ) {
		$kind = is_array( $i ) && isset( $i['kind'] ) ? $i['kind'] : null;
		if ( '3d' === $kind ) {
			return array( 'kind' => '3d' );
		}
		if ( 'image' !== $kind ) {
			throw Vizbl_Button_Error::invalid( 'icon must be { kind: "3d" } or { kind: "image", src }' );
		}
		$src = isset( $i['src'] ) && is_string( $i['src'] ) ? $i['src'] : '';
		if ( strlen( $src ) > self::ICON_SRC_MAX ) {
			throw Vizbl_Button_Error::invalid( 'icon.src: up to 16000 characters' );
		}
		if ( ! preg_match( self::PNG_DATA_URL, $src ) ) {
			throw Vizbl_Button_Error::invalid( 'icon.src must be a PNG image as a data URL' );
		}
		return array( 'kind' => 'image', 'src' => $src );
	}

	/* ---------------- rules ---------------- */

	public static function rule_matches( $rule, $p ) {
		$any = function ( $want, $have ) {
			if ( empty( $want ) ) {
				return true;
			}
			$have = array_map( 'mb_strtolower', (array) $have );
			foreach ( $want as $w ) {
				if ( in_array( mb_strtolower( $w ), $have, true ) ) {
					return true;
				}
			}
			return false;
		};
		return $any( isset( $rule['collections'] ) ? $rule['collections'] : null, $p['collections'] )
			&& $any( isset( $rule['tags'] ) ? $rule['tags'] : null, $p['tags'] )
			&& $any( isset( $rule['product_types'] ) ? $rule['product_types'] : null, $p['type'] ? array( $p['type'] ) : array() );
	}

	/* ---------------- storage ---------------- */

	private static function row_to_button( $r ) {
		return array(
			'id'            => $r->id,
			'connection_id' => $r->connection_id,
			'name'          => $r->name,
			'label'         => $r->label,
			'action'        => json_decode( $r->action, true ),
			'required'      => json_decode( $r->required, true ),
			'rule'          => json_decode( $r->rule, true ),
			'style'         => (object) json_decode( $r->style, true ),
			'position'      => (int) $r->position,
			'status'        => $r->status,
		);
	}

	public static function all() {
		global $wpdb;
		$rows = $wpdb->get_results( $wpdb->prepare( 'SELECT * FROM %i ORDER BY position, created_at', Vizbl_Button_DB::table( 'buttons' ) ) );
		return array_map( array( __CLASS__, 'row_to_button' ), $rows );
	}

	public static function get( $id ) {
		global $wpdb;
		$r = $wpdb->get_row( $wpdb->prepare( 'SELECT * FROM %i WHERE id = %s', Vizbl_Button_DB::table( 'buttons' ), $id ) );
		if ( ! $r ) {
			throw Vizbl_Button_Error::not_found( 'button not found' );
		}
		return self::row_to_button( $r );
	}

	public static function create( $v, $connection_id = null ) {
		global $wpdb;
		$id  = wp_generate_uuid4();
		$now = Vizbl_Button_DB::now();
		$wpdb->insert(
			Vizbl_Button_DB::table( 'buttons' ),
			array(
				'id'            => $id,
				'connection_id' => $connection_id,
				'name'          => $v['name'],
				'label'         => $v['label'],
				'action'        => wp_json_encode( $v['action'] ),
				'required'      => wp_json_encode( isset( $v['required'] ) ? $v['required'] : array() ),
				'rule'          => wp_json_encode( $v['rule'] ),
				'style'         => wp_json_encode( (object) $v['style'] ),
				'position'      => count( self::all() ),
				'status'        => 'active',
				'created_at'    => $now,
				'updated_at'    => $now,
			)
		);
		Vizbl_Button_Store_Catalog::buttons_changed( array( $v['action'] ) );
		return self::get( $id );
	}

	/** Built-in presets, generated from packages/cloud/src/builtin.ts at build time. */
	public static function builtin_presets() {
		$items = json_decode( (string) file_get_contents( VIZBL_BUTTON_DIR . 'includes/builtin-presets.json' ), true ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents
		return is_array( $items ) ? $items : array();
	}

	/**
	 * The id of a widget's default button: the same every time, so the table's primary key lets two
	 * connections finishing together add the button once. Shaped as a UUID, like every button id.
	 */
	private static function default_id( $widget ) {
		$hex     = sha1( self::DEFAULT_ID_NAMESPACE . $widget );
		$variant = dechex( ( hexdec( $hex[16] ) & 0x3 ) | 0x8 );
		return sprintf( '%s-%s-5%s-%s%s-%s', substr( $hex, 0, 8 ), substr( $hex, 8, 4 ), substr( $hex, 13, 3 ), $variant, substr( $hex, 17, 3 ), substr( $hex, 20, 12 ) );
	}

	/**
	 * The buttons a store gets by itself when it connects a Vizbl account (Cloud:
	 * vizbl-default-buttons.ts): one per Vizbl widget the site offers, worded and drawn as its built-in preset,
	 * after the buttons the store has. At the store's first connection, with no Vizbl button yet, a button is on
	 * when the connection issued its widget's key, so a linked product shows it at once; the rest are hidden,
	 * since a button on without its key is a sync problem and Vizbl links every product of a wall art button
	 * by itself. A widget the store has a button of already (visible or hidden, whoever made it, the 3D viewer
	 * standing for 3D & AR) gets none, so a button the merchant removed comes back, hidden, only when the
	 * store connects again; a sync never makes one.
	 *
	 * @param string[] $issued The product types of the public keys the connection issued.
	 * @throws Vizbl_Button_Error When the database refuses a button: the caller must not go on as if they were made.
	 */
	public static function create_defaults( $issued ) {
		global $wpdb;
		$taken    = array();
		$position = 0;
		foreach ( self::all() as $b ) {
			if ( 'vizbl' === $b['action']['type'] ) {
				$taken[ Vizbl_Button_Vizbl::key_id( $b['action'] ) ] = true;
			}
			$position = max( $position, $b['position'] + 1 );
		}
		$first = empty( $taken );
		foreach ( self::builtin_presets() as $preset ) {
			$form   = isset( $preset['form'] ) && is_array( $preset['form'] ) ? $preset['form'] : array();
			$action = isset( $form['action'] ) && is_array( $form['action'] ) ? $form['action'] : array();
			if ( ! isset( $action['type'], $action['widget'] ) || 'vizbl' !== $action['type'] ) {
				continue;
			}
			$widget = $action['widget'];
			$key_id = Vizbl_Button_Vizbl::key_id( $action );
			if ( in_array( $widget, self::WIDGETS_WITHOUT_DEFAULT, true ) || isset( $taken[ $key_id ] ) || ! Vizbl_Button_Vizbl::offers_widget( $widget ) ) {
				continue;
			}
			$v      = self::validate( $form );
			$now    = Vizbl_Button_DB::now();
			$shown  = $first && ! Vizbl_Button_Store_Catalog::links_by_itself( $widget )
				&& in_array( Vizbl_Button_Store_Connection::product_type( $key_id ), $issued, true );
			$status = $shown ? 'active' : 'hidden';
			$written = $wpdb->query(
				$wpdb->prepare(
					'INSERT IGNORE INTO %i (id, name, label, action, required, rule, style, position, status, created_at, updated_at) VALUES (%s, %s, %s, %s, %s, %s, %s, %d, %s, %s, %s)',
					Vizbl_Button_DB::table( 'buttons' ),
					self::default_id( $widget ),
					$v['name'],
					$v['label'],
					wp_json_encode( $v['action'] ),
					wp_json_encode( $v['required'] ),
					wp_json_encode( $v['rule'] ),
					wp_json_encode( (object) $v['style'] ),
					$position,
					$status,
					$now,
					$now
				)
			);
			// A button already there is skipped and answers 0; false is a write the database refused.
			if ( false === $written ) {
				throw new Vizbl_Button_Error( 'storage_failed', sprintf( 'This store could not save its %s buttons.', VIZBL_BUTTON_BRAND ), 500 ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped
			}
			++$position;
		}
	}

	public static function update( $id, $v ) {
		global $wpdb;
		$before = self::get( $id );
		$cols   = array(
			'name'       => $v['name'],
			'label'      => $v['label'],
			'action'     => wp_json_encode( $v['action'] ),
			'rule'       => wp_json_encode( $v['rule'] ),
			'style'      => wp_json_encode( (object) $v['style'] ),
			'updated_at' => Vizbl_Button_DB::now(),
		);
		if ( isset( $v['required'] ) ) {
			$cols['required'] = wp_json_encode( $v['required'] );
		}
		$wpdb->update( Vizbl_Button_DB::table( 'buttons' ), $cols, array( 'id' => $before['id'] ) );
		Vizbl_Button_Store_Catalog::buttons_changed( array( $before['action'], $v['action'] ) );
		return self::get( $id );
	}

	public static function set_status( $id, $status ) {
		global $wpdb;
		$before = self::get( $id );
		$wpdb->update( Vizbl_Button_DB::table( 'buttons' ), array( 'status' => $status, 'updated_at' => Vizbl_Button_DB::now() ), array( 'id' => $id ) );
		if ( $before['status'] !== $status ) {
			Vizbl_Button_Store_Catalog::buttons_changed( array( $before['action'] ) );
		}
	}

	public static function delete( $id ) {
		global $wpdb;
		$b = self::get( $id );
		if ( $b['connection_id'] ) {
			throw Vizbl_Button_Error::conflict( 'this button belongs to a connection; remove the connection to remove it' );
		}
		$wpdb->delete( Vizbl_Button_DB::table( 'buttons' ), array( 'id' => $id ) );
		Vizbl_Button_Store_Catalog::buttons_changed( array( $b['action'] ) );
	}

	public static function reorder( $ids ) {
		global $wpdb;
		foreach ( array_values( $ids ) as $i => $id ) {
			$wpdb->update( Vizbl_Button_DB::table( 'buttons' ), array( 'position' => $i ), array( 'id' => $id ) );
		}
	}

	/** What the editor shows: URLs and file names back as text. */
	public static function to_form( $b ) {
		$a = $b['action'];
		if ( 'vizbl' === $a['type'] ) {
			$action = $a;
		} elseif ( 'widget' === $a['type'] ) {
			$action = array( 'type' => 'widget', 'script' => $a['script'], 'consent' => isset( $a['consent'] ) ? $a['consent'] : 'essential', 'load' => isset( $a['load'] ) ? $a['load'] : 'click' );
		} elseif ( 'page' === $a['type'] ) {
			$action = array_filter( array( 'type' => 'page', 'url' => Vizbl_Button_Template::to_text( $a['url'] ), 'title' => isset( $a['title'] ) ? $a['title'] : null, 'size' => isset( $a['size'] ) ? $a['size'] : 'large', 'open' => isset( $a['open'] ) ? $a['open'] : 'window' ), array( __CLASS__, 'not_null' ) );
		} elseif ( 'file' === $a['type'] ) {
			$action = array( 'type' => 'file', 'url' => Vizbl_Button_Template::to_text( $a['url'] ), 'filename' => isset( $a['filename'] ) ? Vizbl_Button_Template::to_text( $a['filename'] ) : '' );
		} else {
			$action = array( 'type' => 'link', 'url' => Vizbl_Button_Template::to_text( $a['url'] ), 'target' => isset( $a['target'] ) ? $a['target'] : '_blank' );
		}
		return array(
			'id'            => $b['id'],
			'name'          => $b['name'],
			'label'         => $b['label'],
			'status'        => $b['status'],
			'position'      => $b['position'],
			'connection_id' => $b['connection_id'],
			'required'      => $b['required'],
			'rule'          => $b['rule'],
			'style'         => $b['style'],
			'action'        => $action,
		);
	}
}
