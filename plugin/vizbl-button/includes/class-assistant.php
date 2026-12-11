<?php
defined( 'ABSPATH' ) || exit;

/**
 * Claire, the assistant on the Home screen (VZ-2768). The model runs in the Vizbl app
 * (packages/cloud/src/routes/store-assistant.ts), which also keeps the conversation and its limits;
 * the store's data stays here. The plugin signs in with the store key of the connected Vizbl
 * account, sends the merchant's message and answers the tool calls the model makes from this
 * site's own database, until a reply asks for none. The assistant only reads: it drafts and changes
 * nothing, so there are no proposals to apply and nothing to undo.
 *
 *   GET  /store/assistant/status          whether the assistant is on, and today's use
 *   POST /store/assistant/messages        the merchant's message → replies and tool calls
 *   POST /store/assistant/tool-results    the answers to those calls → replies and tool calls
 *   GET  /store/assistant/sessions/{id}   the conversation as the panel shows it
 */
class Vizbl_Button_Assistant {
	const APP_SUBDOMAIN = 'store-app';
	const STATUS        = '/store/assistant/status';
	const MESSAGES      = '/store/assistant/messages';
	const TOOL_RESULTS  = '/store/assistant/tool-results';
	const SESSIONS      = '/store/assistant/sessions/';
	/** The status is asked as the Home screen opens: it must not hold the screen. */
	const STATUS_TIMEOUT = 8;
	/** One model call, thinking included. */
	const STEP_TIMEOUT = 90;
	/** As many model calls as the app makes in a turn (MAX_STEPS in packages/cloud/src/assistant.ts), and one to be told so. */
	const MAX_ROUNDS = 9;
	/** A whole turn, for hosts that count the time of outbound calls. */
	const TURN_SECONDS = 600;
	/** The longest answer the app takes for one tool call, in bytes. */
	const ANSWER_MAX = 60000;
	const SEARCH_RESULTS = 20;
	const OVERVIEW_TERMS = 50;
	const OPTION_SAMPLES = 8;
	const FIELDS_SHOWN   = 30;
	const UUID           = '/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i';
	const UNAVAILABLE    = array( 'available' => false, 'used_today' => 0, 'daily_limit' => 0 );
	const USAGE_COUNTS   = array( 'calls', 'input', 'output', 'cache_read', 'cache_write', 'usd' );

	/**
	 * The Vizbl app the assistant runs in. A test store points it at the dev app in wp-config.php:
	 * define( 'VIZBL_BUTTON_APP_BASE', 'https://store-app-dev.vizbl.com' ); the filter vizbl_button_app_base has the last word.
	 */
	public static function app_base() {
		$base = defined( 'VIZBL_BUTTON_APP_BASE' ) ? (string) constant( 'VIZBL_BUTTON_APP_BASE' ) : 'https://' . self::APP_SUBDOMAIN . '.' . VIZBL_BUTTON_DOMAIN;
		return rtrim( (string) apply_filters( 'vizbl_button_app_base', $base ), '/' );
	}

	/* ---------------- calls to the app ---------------- */

	/** One call with the store key; answers the HTTP status (0 when no answer came) and the JSON body. */
	private static function call( $method, $path, $body, $timeout ) {
		$args = array(
			'method'  => $method,
			'timeout' => $timeout,
			'headers' => array( 'Accept' => 'application/json', 'Authorization' => 'Bearer ' . Vizbl_Button_Store_Connection::secret() ),
		);
		if ( null !== $body ) {
			$args['headers']['Content-Type'] = 'application/json';
			$args['body']                    = wp_json_encode( $body );
		}
		$r = wp_remote_request( self::app_base() . $path, $args );
		if ( is_wp_error( $r ) ) {
			return array( 'status' => 0, 'body' => array() );
		}
		$json = json_decode( (string) wp_remote_retrieve_body( $r ), true );
		return array( 'status' => (int) wp_remote_retrieve_response_code( $r ), 'body' => is_array( $json ) ? $json : array() );
	}

	/** The app's answer, or the error it stands for: its own words for what the merchant can act on. */
	private static function answered( $answer ) {
		$status = $answer['status'];
		if ( $status >= 200 && $status < 300 ) {
			return $answer['body'];
		}
		$said = isset( $answer['body']['message'] ) && is_string( $answer['body']['message'] ) ? $answer['body']['message'] : '';
		if ( 400 === $status ) {
			throw Vizbl_Button_Error::invalid( '' !== $said ? $said : 'The assistant could not read the message.' ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped -- A REST error, sent as JSON and shown as text by the admin; never printed as HTML.
		}
		if ( 404 === $status ) {
			throw Vizbl_Button_Error::not_found( 'conversation not found' );
		}
		if ( 409 === $status && '' !== $said ) {
			throw Vizbl_Button_Error::conflict( $said ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped -- A REST error, sent as JSON and shown as text by the admin; never printed as HTML.
		}
		if ( 401 === $status ) {
			throw Vizbl_Button_Error::invalid( 'The assistant works for a store connected to Vizbl: connect the account again in Account.' );
		}
		throw new Vizbl_Button_Error( 'unavailable', 'The assistant cannot be reached right now. Try again in a minute.', 503 );
	}

	private static function connected() {
		if ( null === Vizbl_Button_Store_Connection::secret() ) {
			throw new Vizbl_Button_Error( 'not_available', 'Connect your Vizbl account in Account to use the assistant.', 503 );
		}
	}

	/* ---------------- what the admin asks ---------------- */

	/** Off while the store is not connected to Vizbl, and while the app does not answer: every screen works without it. */
	public static function status() {
		if ( null === Vizbl_Button_Store_Connection::secret() ) {
			return self::UNAVAILABLE;
		}
		$answer = self::call( 'GET', self::STATUS, null, self::STATUS_TIMEOUT );
		$body   = $answer['body'];
		if ( 200 !== $answer['status'] || ! isset( $body['available'], $body['used_today'], $body['daily_limit'] ) ) {
			return self::UNAVAILABLE;
		}
		return array( 'available' => (bool) $body['available'], 'used_today' => (int) $body['used_today'], 'daily_limit' => (int) $body['daily_limit'] );
	}

	/** The panel's first screen: questions the assistant answers by reading this store. No model call. */
	public static function first_run() {
		return array(
			'kind'        => 'general',
			'summary'     => array(),
			'suggestions' => array(
				array( 'title' => 'Which products show a button?', 'prompt' => 'Which of my products show a button right now?' ),
				array( 'title' => 'Why is a button not showing?', 'prompt' => 'Check my buttons and tell me why one might not show on a product page.' ),
				array( 'title' => 'Where do the buttons appear?', 'prompt' => 'Where do my buttons appear on product pages, and how do I move them?' ),
			),
		);
	}

	/** The merchant's message: the model's replies once it has read what it asked for. */
	public static function message( $session_id, $text ) {
		self::connected();
		if ( ! is_string( $text ) || '' === trim( $text ) ) {
			throw Vizbl_Button_Error::invalid( 'message must be 1–4000 characters' );
		}
		if ( null !== $session_id && ! ( is_string( $session_id ) && preg_match( self::UUID, $session_id ) ) ) {
			throw Vizbl_Button_Error::not_found( 'conversation not found' );
		}
		wc_set_time_limit( self::TURN_SECONDS );
		$turn    = self::answered( self::call( 'POST', self::MESSAGES, array( 'session_id' => $session_id, 'text' => $text ), self::STEP_TIMEOUT ) );
		$replies = array();
		$usage   = array_fill_keys( self::USAGE_COUNTS, 0 ) + array( 'tools' => array() );
		$refused = false;
		for ( $round = 0; $round < self::MAX_ROUNDS; $round++ ) {
			$session = isset( $turn['session_id'] ) ? (string) $turn['session_id'] : '';
			$calls   = isset( $turn['calls'] ) && is_array( $turn['calls'] ) ? $turn['calls'] : array();
			if ( ! preg_match( self::UUID, $session ) ) {
				throw new Vizbl_Button_Error( 'unavailable', 'The assistant answered with something unreadable. Try again in a minute.', 503 );
			}
			foreach ( isset( $turn['replies'] ) && is_array( $turn['replies'] ) ? $turn['replies'] : array() as $reply ) {
				$replies[] = (string) $reply;
			}
			$spent = isset( $turn['usage'] ) && is_array( $turn['usage'] ) ? $turn['usage'] : array();
			foreach ( self::USAGE_COUNTS as $count ) {
				$usage[ $count ] += isset( $spent[ $count ] ) && is_numeric( $spent[ $count ] ) ? $spent[ $count ] + 0 : 0;
			}
			$usage['tools'] = array_merge( $usage['tools'], isset( $spent['tools'] ) && is_array( $spent['tools'] ) ? array_map( 'strval', $spent['tools'] ) : array() );
			$refused        = $refused || ! empty( $turn['refused'] );
			if ( ! $calls ) {
				$out = array( 'session_id' => $session, 'replies' => $replies, 'proposals' => array(), 'usage' => $usage );
				return $refused ? $out + array( 'refused' => true ) : $out;
			}
			$turn = self::answered( self::call( 'POST', self::TOOL_RESULTS, array( 'session_id' => $session, 'results' => array_map( array( __CLASS__, 'answer_call' ), $calls ) ), self::STEP_TIMEOUT ) );
		}
		throw new Vizbl_Button_Error( 'unavailable', 'The assistant did not finish its answer. Try again in a minute.', 503 );
	}

	public static function conversation( $session_id ) {
		self::connected();
		if ( ! preg_match( self::UUID, (string) $session_id ) ) {
			throw Vizbl_Button_Error::not_found( 'conversation not found' );
		}
		return self::answered( self::call( 'GET', self::SESSIONS . rawurlencode( $session_id ), null, self::STATUS_TIMEOUT ) );
	}

	/* ---------------- the tools, answered from this site ---------------- */

	/** One tool call answered: its result as JSON, or what went wrong in words the model can act on. */
	private static function answer_call( $call ) {
		$id    = is_array( $call ) && isset( $call['id'] ) ? (string) $call['id'] : '';
		$name  = is_array( $call ) && isset( $call['name'] ) ? (string) $call['name'] : '';
		$input = is_array( $call ) && isset( $call['input'] ) && is_array( $call['input'] ) ? $call['input'] : array();
		try {
			$content = wp_json_encode( self::run_tool( $name, $input ) );
		} catch ( Vizbl_Button_Error $e ) {
			return array( 'id' => $id, 'content' => $e->getMessage(), 'is_error' => true );
		}
		if ( ! is_string( $content ) || strlen( $content ) > self::ANSWER_MAX ) {
			return array( 'id' => $id, 'content' => 'The result is too large to read at once. Ask for less: a narrower search.', 'is_error' => true );
		}
		return array( 'id' => $id, 'content' => $content );
	}

	private static function text_input( $input, $field ) {
		return isset( $input[ $field ] ) && is_scalar( $input[ $field ] ) ? trim( (string) $input[ $field ] ) : '';
	}

	/** The read tools of packages/cloud/src/assistant.ts (assistantReadTools), over this site's data. */
	private static function run_tool( $name, $input ) {
		switch ( $name ) {
			case 'get_shop':
				$buttons = Vizbl_Button_Buttons::all();
				return array(
					'name'           => get_bloginfo( 'name' ),
					'platform'       => 'woocommerce',
					'placement'      => Vizbl_Button_Storefront::saved_placement(),
					'buttons'        => count( $buttons ),
					'active_buttons' => count( array_filter( $buttons, function ( $b ) { return 'active' === $b['status']; } ) ),
				);
			case 'search_products':
				return self::search_products( self::text_input( $input, 'query' ), self::text_input( $input, 'collection' ) );
			case 'catalog_overview':
				return self::catalog_overview();
			case 'list_buttons':
				return self::list_buttons();
			case 'list_connections':
				return array_map(
					function ( $c ) {
						return array( 'id' => $c['id'], 'name' => $c['name'], 'status' => $c['status'], 'publisher' => $c['publisher_domain'], 'writes' => $c['declared_keys'] );
					},
					Vizbl_Button_Connections::all()
				);
			case 'sample_product_data':
				return array( 'products' => Vizbl_Button_Vizbl::coverage()['products'], 'fields' => array_slice( Vizbl_Button_Vizbl::fields(), 0, self::FIELDS_SHOWN ) );
			case 'inspect_theme':
				return Vizbl_Button_Storefront::theme_report( Vizbl_Button_Storefront::saved_placement() );
			case 'diagnose_button':
				return self::diagnose( self::text_input( $input, 'button_id' ), self::text_input( $input, 'product_id' ), self::text_input( $input, 'variant_id' ) );
			default:
				throw Vizbl_Button_Error::invalid( 'unknown tool ' . $name ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped -- becomes a tool result for the model, never printed as HTML.
		}
	}

	/** A product as a search shows it: enough to tell products apart and to name a variant. */
	private static function found_product( $p ) {
		return array(
			'id'          => $p['id'],
			'title'       => $p['title'],
			'handle'      => $p['handle'],
			'type'        => $p['type'],
			'collections' => $p['collections'],
			'tags'        => $p['tags'],
			'variants'    => array_map(
				function ( $v ) {
					return array( 'id' => $v['id'], 'title' => $v['title'], 'sku' => $v['sku'], 'options' => $v['options'] );
				},
				$p['variants']
			),
		);
	}

	/** By words in the title, by SKU or by id, within a category when one is named. */
	private static function search_products( $query, $collection ) {
		$args = array( 'status' => 'publish', 'limit' => self::SEARCH_RESULTS, 'orderby' => 'title', 'order' => 'ASC', 'return' => 'ids' );
		if ( '' !== $collection ) {
			$term = get_term_by( 'name', $collection, 'product_cat' );
			if ( ! $term ) {
				return array();
			}
			$args['category'] = array( $term->slug );
		}
		$ids = array();
		if ( '' !== $query ) {
			if ( ctype_digit( $query ) && Vizbl_Button_Catalog::get( $query ) ) {
				$ids[] = (int) $query;
			}
			$by_sku = wc_get_product_id_by_sku( $query );
			if ( $by_sku ) {
				// A variation's SKU names its product.
				$parent = wp_get_post_parent_id( $by_sku );
				$ids[]  = $parent ? $parent : $by_sku;
			}
			$args['s'] = $query;
		}
		$ids   = array_slice( array_values( array_unique( array_merge( $ids, array_map( 'intval', wc_get_products( $args ) ) ) ) ), 0, self::SEARCH_RESULTS );
		$found = array_filter( array_map( array( 'Vizbl_Button_Catalog', 'get' ), $ids ) );
		if ( '' !== $collection ) {
			$found = array_filter( $found, function ( $p ) use ( $collection ) { return in_array( $collection, $p['collections'], true ); } );
		}
		return array_values( array_map( array( __CLASS__, 'found_product' ), $found ) );
	}

	private static function catalog_overview() {
		$terms = function ( $taxonomy ) {
			$found = get_terms( array( 'taxonomy' => $taxonomy, 'hide_empty' => true, 'orderby' => 'count', 'order' => 'DESC', 'number' => self::OVERVIEW_TERMS ) );
			return is_array( $found ) ? $found : array();
		};
		$options = array();
		foreach ( wc_get_attribute_taxonomies() as $attribute ) {
			$values    = get_terms( array( 'taxonomy' => wc_attribute_taxonomy_name( $attribute->attribute_name ), 'hide_empty' => false, 'fields' => 'names', 'number' => self::OPTION_SAMPLES ) );
			$options[] = array( 'name' => $attribute->attribute_label, 'sample_values' => is_array( $values ) ? array_map( 'html_entity_decode', $values ) : array() );
		}
		return array(
			'products'        => Vizbl_Button_Vizbl::coverage()['products'],
			'collections'     => array_map( function ( $t ) { return array( 'name' => html_entity_decode( $t->name ), 'products' => (int) $t->count ); }, $terms( 'product_cat' ) ),
			'tags'            => array_map( function ( $t ) { return html_entity_decode( $t->name ); }, $terms( 'product_tag' ) ),
			'product_types'   => array_map( function ( $t ) { return $t->name; }, $terms( 'product_type' ) ),
			'variant_options' => $options,
		);
	}

	private static function list_buttons() {
		$names = array();
		foreach ( Vizbl_Button_Connections::all() as $c ) {
			$names[ $c['id'] ] = $c['name'];
		}
		return array_map(
			function ( $b ) use ( $names ) {
				$form = Vizbl_Button_Buttons::to_form( $b );
				return array(
					'id'         => $form['id'],
					'name'       => $form['name'],
					'label'      => $form['label'],
					'status'     => $form['status'],
					'action'     => $form['action'],
					'rule'       => $form['rule'],
					'requires'   => $form['required'],
					'connection' => $b['connection_id'] && isset( $names[ $b['connection_id'] ] ) ? $names[ $b['connection_id'] ] : null,
				);
			},
			Vizbl_Button_Buttons::all()
		);
	}

	/**
	 * Why a button does or does not show on a product, as `diagnose` in packages/cloud/src/assistant.ts:
	 * the checks run in the order the storefront applies them, and the first that fails is the cause.
	 */
	private static function diagnose( $button_id, $product_id, $variant_id ) {
		$b = Vizbl_Button_Buttons::get( $button_id );
		$p = Vizbl_Button_Catalog::get( $product_id, true );
		if ( ! $p ) {
			throw Vizbl_Button_Error::not_found( 'product not found' );
		}
		$checks = array();
		$cause  = null;
		$fix    = null;
		$fail   = function ( $check, $why, $what, $detail = null ) use ( &$checks, &$cause, &$fix ) {
			$checks[] = array_filter( array( 'check' => $check, 'ok' => false, 'detail' => $detail ), array( 'Vizbl_Button_Buttons', 'not_null' ) );
			if ( null === $cause ) {
				$cause = $why;
				$fix   = $what;
			}
		};
		$pass   = function ( $check, $detail = null ) use ( &$checks ) {
			$checks[] = array_filter( array( 'check' => $check, 'ok' => true, 'detail' => $detail ), array( 'Vizbl_Button_Buttons', 'not_null' ) );
		};

		if ( 'active' !== $b['status'] ) {
			$fail( 'status', 'The button is hidden.', 'Show it again on the Buttons screen.' );
		} else {
			$pass( 'status' );
		}

		if ( ! Vizbl_Button_Buttons::rule_matches( $b['rule'], $p ) ) {
			$has = array_filter(
				array(
					$p['collections'] ? 'collections ' . implode( ', ', $p['collections'] ) : null,
					$p['tags'] ? 'tags ' . implode( ', ', $p['tags'] ) : null,
					$p['type'] ? 'type ' . $p['type'] : null,
				)
			);
			$fail(
				'rule',
				sprintf( '“%s” does not match who the button is for.', $p['title'] ),
				sprintf( 'Add one of this product’s collections or tags to the button’s rule. The product has %s.', $has ? implode( '; ', $has ) : 'no collections, tags or type' ),
				wp_json_encode( $b['rule'] )
			);
		} else {
			$pass( 'rule' );
		}

		if ( $b['connection_id'] ) {
			$live = array_filter( Vizbl_Button_Connections::all(), function ( $c ) use ( $b ) { return $c['id'] === $b['connection_id']; } );
			if ( ! $live ) {
				$fail( 'connection', 'The service this button belongs to was disconnected.', 'Connect the service again, or delete the button.' );
			} else {
				$pass( 'connection' );
			}
		}

		$variants = '' === $variant_id ? $p['variants'] : array_values( array_filter( $p['variants'], function ( $v ) use ( $variant_id ) { return $v['id'] === $variant_id; } ) );
		if ( ! $variants ) {
			throw Vizbl_Button_Error::not_found( 'variant not found on this product' );
		}
		$need_data   = array();
		$need_fields = array();
		foreach ( is_array( $b['required'] ) ? $b['required'] : array() as $r ) {
			if ( 0 === strpos( $r, 'data.' ) ) {
				$need_data[] = substr( $r, 5 );
			} elseif ( preg_match( '/^(product|variant)\.fields\.(.+)$/', $r, $m ) ) {
				$need_fields[] = array( 'owner' => $m[1], 'key' => $m[2] );
			}
		}
		if ( $need_data || $need_fields ) {
			$data    = json_decode( wp_json_encode( Vizbl_Button_Data::public_for_product( $p['id'], array_map( function ( $v ) { return $v['id']; }, $variants ) ) ), true );
			$missing = array_values(
				array_filter(
					$variants,
					function ( $v ) use ( $data, $need_data, $need_fields, $p ) {
						foreach ( $need_data as $key ) {
							if ( ! isset( $data['variants'][ $v['id'] ][ $key ] ) && ! isset( $data['product'][ $key ] ) && ! isset( $data['shop'][ $key ] ) ) {
								return true;
							}
						}
						foreach ( $need_fields as $field ) {
							$variation = 'variant' === $field['owner'] ? wc_get_product( (int) $v['id'] ) : null;
							$fields    = $variation ? Vizbl_Button_Catalog::fields( $variation ) : $p['fields'];
							if ( ! isset( $fields[ $field['key'] ] ) || '' === $fields[ $field['key'] ] ) {
								return true;
							}
						}
						return false;
					}
				)
			);
			$titles  = implode( ', ', array_map( function ( $v ) { return $v['title']; }, $missing ) );
			$which   = count( $missing ) === count( $p['variants'] ) ? 'any variant' : 'variant' . ( count( $missing ) > 1 ? 's ' : ' ' ) . $titles;
			if ( $missing && count( $missing ) === count( $variants ) ) {
				if ( $need_fields && ! $need_data ) {
					$field = $need_fields[0];
					$fail( 'data', sprintf( 'The %s field is empty for %s.', $field['key'], $which ), sprintf( 'Fill the %s %s field in the product editor; the button appears once it has a value.', $field['key'], $field['owner'] ) );
				} else {
					$fail( 'data', sprintf( 'There is no %s value for %s.', implode( ', ', $need_data ), $which ), 'The connected service has not written it yet. Check the product in that service, or ask its support to sync it.' );
				}
			} elseif ( $missing ) {
				$pass( 'data', 'shows for some variants; missing for ' . $which );
			} else {
				$pass( 'data' );
			}
		}

		// The script loads on every product page, so the buttons always have a place: the report says which.
		$theme = Vizbl_Button_Storefront::theme_report( Vizbl_Button_Storefront::saved_placement() );
		$pass( 'placement', $theme['finding'] );

		if ( null !== $cause ) {
			return array( 'shows' => false, 'cause' => $cause, 'fix' => $fix, 'checks' => $checks );
		}
		$also = array( 'A cached page: reload without cache.' );
		if ( 'vizbl' === $b['action']['type'] ) {
			array_unshift( $also, sprintf( 'A %1$s button shows only for a product linked to a %1$s object: see the Products screen.', VIZBL_BUTTON_BRAND ) );
		}
		return array( 'shows' => true, 'also_check' => $also, 'checks' => $checks );
	}
}
