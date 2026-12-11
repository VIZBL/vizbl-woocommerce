<?php
defined( 'ABSPATH' ) || exit;

/**
 * The store's connection to a Vizbl account (VZ-2298), as packages/cloud/src/vizbl-store-connect.ts
 * does it for the hosted platforms. The merchant approves the store on a Vizbl page in a popup;
 * Vizbl sends the popup back to wp-admin with a one-time code, which this site exchanges for a
 * secret key bound to the store. The plugin's code runs on the merchant's own server, so it is a
 * public client: it proves itself with PKCE alone and has no client secret.
 *
 *   POST   /developer-api/store-connections/requests   register a request → the consent page
 *   POST   /developer-api/store-connections/token      the code → the store key
 *   GET    /developer-api/store-connection             public keys and the hosts the connection added
 *   PUT    /developer-api/store-connection/domains
 *   DELETE /developer-api/store-connection             end the connection: the key is revoked
 */
class Vizbl_Button_Store_Connection {
	const OPTION          = 'vizbl_button_store_connection';
	const CLIENT_ID       = 'vizbl-woocommerce';
	const PLATFORM        = 'woocommerce';
	const CALLBACK_ACTION = 'vizbl_button_connect';
	const ATTEMPT_PREFIX  = 'vizbl_button_connect_';
	/** As long as Vizbl keeps a request: enough to sign up and confirm an email on the way. */
	const ATTEMPT_TTL = 1800;
	const TIMEOUT     = 12;
	const REQUESTS    = '/developer-api/store-connections/requests';
	const TOKEN       = '/developer-api/store-connections/token';
	const CONNECTION  = '/developer-api/store-connection';
	const ACCOUNT     = '/developer-api/account';
	/** Vizbl is busy or down: the same call may succeed later. */
	const UNREACHED = 0;

	/* ---------------- what is stored ---------------- */

	private static function stored() {
		$s = get_option( self::OPTION, array() );
		return is_array( $s ) ? $s : array();
	}

	/** The key that seals what is kept in the database: derived from this site's own salt. */
	private static function sealing_key() {
		return sodium_crypto_generichash( wp_salt( 'auth' ), '', SODIUM_CRYPTO_SECRETBOX_KEYBYTES );
	}

	private static function seal( $plain ) {
		$nonce = random_bytes( SODIUM_CRYPTO_SECRETBOX_NONCEBYTES );
		return base64_encode( $nonce . sodium_crypto_secretbox( $plain, $nonce, self::sealing_key() ) ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_encode -- binary ciphertext for an option value.
	}

	/** The sealed value, or null when it cannot be opened (the site's salts changed). */
	private static function unseal( $sealed ) {
		$raw = is_string( $sealed ) ? base64_decode( $sealed, true ) : false; // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_decode
		if ( false === $raw || strlen( $raw ) <= SODIUM_CRYPTO_SECRETBOX_NONCEBYTES ) {
			return null;
		}
		$plain = sodium_crypto_secretbox_open( substr( $raw, SODIUM_CRYPTO_SECRETBOX_NONCEBYTES ), substr( $raw, 0, SODIUM_CRYPTO_SECRETBOX_NONCEBYTES ), self::sealing_key() );
		return false === $plain ? null : $plain;
	}

	/** The store key, or null while the store is not connected. It never leaves the server. */
	public static function secret() {
		$s = self::stored();
		return isset( $s['secret'] ) ? self::unseal( $s['secret'] ) : null;
	}

	private static function forget() {
		delete_option( self::OPTION );
	}

	/* ---------------- this store, as Vizbl is told ---------------- */

	private static function host() {
		return strtolower( (string) wp_parse_url( home_url(), PHP_URL_HOST ) );
	}

	/**
	 * Where Vizbl sends the merchant back, or null when this site cannot be connected: Vizbl takes
	 * only an https address under /wp-admin/ on the store's own domain (or its www. twin).
	 */
	public static function redirect_uri() {
		$uri  = add_query_arg( 'action', self::CALLBACK_ACTION, admin_url( 'admin-post.php' ) );
		$url  = wp_parse_url( $uri );
		$host = isset( $url['host'] ) ? strtolower( $url['host'] ) : '';
		$ok   = isset( $url['scheme'], $url['path'] ) && 'https' === $url['scheme'] && empty( $url['port'] )
			&& 0 === strpos( $url['path'], '/wp-admin/' ) && in_array( $host, Vizbl_Button_Vizbl::domains_for( self::host() ), true );
		return $ok ? $uri : null;
	}

	/** The connection as the admin sees it: never the key. */
	public static function state() {
		$s    = self::stored();
		$out  = array( 'connected' => null !== self::secret(), 'can_connect' => null !== self::redirect_uri() );
		$keep = $out['connected'] ? array( 'connected_at', 'account', 'last_sync' ) : array();
		foreach ( $keep as $field ) {
			if ( isset( $s[ $field ] ) ) {
				$out[ $field ] = $s[ $field ];
			}
		}
		return $out;
	}

	/* ---------------- calls to Vizbl ---------------- */

	/** One call; answers the HTTP status (UNREACHED when no answer came) and the JSON body. */
	private static function call( $method, $path, $body = null, $secret = null ) {
		$headers = array( 'Accept' => 'application/json', 'x-app-type' => 'vizbl' );
		if ( null !== $secret ) {
			$headers['Authorization'] = 'Bearer ' . $secret;
		}
		$args = array( 'method' => $method, 'timeout' => self::TIMEOUT, 'headers' => $headers );
		if ( null !== $body ) {
			$args['headers']['Content-Type'] = 'application/json';
			$args['body']                    = wp_json_encode( $body );
		}
		$r = wp_remote_request( Vizbl_Button_Vizbl::api_base() . $path, $args );
		if ( is_wp_error( $r ) ) {
			return array( 'status' => self::UNREACHED, 'body' => array() );
		}
		$json = json_decode( (string) wp_remote_retrieve_body( $r ), true );
		return array( 'status' => (int) wp_remote_retrieve_response_code( $r ), 'body' => is_array( $json ) ? $json : array() );
	}

	private static function succeeded( $answer ) {
		return $answer['status'] >= 200 && $answer['status'] < 300;
	}

	/** An answer that says nothing about the request: worth trying again. */
	private static function busy( $answer ) {
		return self::UNREACHED === $answer['status'] || 429 === $answer['status'] || $answer['status'] >= 500;
	}

	/** Why Vizbl refused, in its own words where it gave any. */
	private static function reason( $answer ) {
		foreach ( array( 'error_description', 'message', 'error' ) as $field ) {
			if ( isset( $answer['body'][ $field ] ) && is_string( $answer['body'][ $field ] ) ) {
				return substr( $answer['body'][ $field ], 0, 200 );
			}
		}
		return self::UNREACHED === $answer['status'] ? 'Vizbl could not be reached' : 'HTTP ' . $answer['status'];
	}

	private static function unavailable( $message ) {
		return new Vizbl_Button_Error( 'unavailable', $message, 503 );
	}

	/**
	 * A call with the store key. A key Vizbl answers 401 to is over (revoked in the account, the
	 * store disconnected there): the connection is forgotten, so the admin offers Connect again.
	 */
	public static function as_store( $method, $path, $body = null ) {
		$secret = self::secret();
		if ( null === $secret ) {
			throw Vizbl_Button_Error::invalid( 'Vizbl is not connected' );
		}
		$answer = self::call( $method, $path, $body, $secret );
		if ( 401 === $answer['status'] ) {
			self::forget();
			throw Vizbl_Button_Error::invalid( 'Vizbl no longer accepts the key of this store: connect the account again.' );
		}
		return $answer;
	}

	/* ---------------- connecting ---------------- */

	private static function base64url( $bytes ) {
		return rtrim( strtr( base64_encode( $bytes ), '+/', '-_' ), '=' ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_encode -- RFC 7636 encoding.
	}

	private static function attempt_key( $state ) {
		return self::ATTEMPT_PREFIX . hash( 'sha256', $state );
	}

	/** Registers the request with Vizbl and answers its consent page, for the popup. */
	public static function start() {
		$redirect = self::redirect_uri();
		if ( null === $redirect ) {
			throw self::unavailable( 'This site cannot be connected: Vizbl needs it served over https, with wp-admin on the store\'s own domain.' ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped
		}
		$state    = self::base64url( random_bytes( 32 ) );
		$verifier = self::base64url( random_bytes( 32 ) );
		set_transient( self::attempt_key( $state ), self::seal( $verifier ), self::ATTEMPT_TTL );
		$host   = self::host();
		$others = array_values( array_diff( Vizbl_Button_Vizbl::domains_for( $host ), array( $host ) ) );
		$answer = self::call(
			'POST',
			self::REQUESTS,
			array(
				'client_id'             => self::CLIENT_ID,
				'platform'              => self::PLATFORM,
				'store'                 => array_filter( array( 'external_id' => $host, 'domain' => $host, 'domains' => $others, 'name' => substr( trim( get_bloginfo( 'name' ) ), 0, 255 ) ) ),
				'redirect_uri'          => $redirect,
				'state'                 => $state,
				'code_challenge'        => self::base64url( hash( 'sha256', $verifier, true ) ),
				'code_challenge_method' => 'S256',
			)
		);
		if ( self::busy( $answer ) ) {
			throw self::unavailable( 'Vizbl cannot be reached right now. Try again in a minute.' );
		}
		if ( ! self::succeeded( $answer ) || empty( $answer['body']['consent_url'] ) || ! is_string( $answer['body']['consent_url'] ) ) {
			throw Vizbl_Button_Error::invalid( 'Vizbl refused the connection request: ' . self::reason( $answer ) ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped
		}
		return array( 'status' => 'approval_required', 'consent_url' => $answer['body']['consent_url'] );
	}

	private static function failed( $reason ) {
		return array( 'status' => 'failed', 'reason' => $reason );
	}

	/** The code is good for one exchange, so only a try Vizbl could not serve is repeated, once. */
	private static function exchange( $code, $verifier ) {
		$body   = array( 'client_id' => self::CLIENT_ID, 'code' => $code, 'code_verifier' => $verifier, 'redirect_uri' => (string) self::redirect_uri() );
		$answer = self::call( 'POST', self::TOKEN, $body );
		if ( self::busy( $answer ) ) {
			sleep( 1 );
			$answer = self::call( 'POST', self::TOKEN, $body );
		}
		return $answer;
	}

	/**
	 * The merchant came back from the consent page: uses up the connection the state names (once,
	 * never after it expired), exchanges the code for the store key, reads the account with it, gives
	 * the store its buttons and syncs. A connection that cannot be kept gives its key back.
	 *
	 * @param array $query code, state and error as Vizbl sent them.
	 * @return array status connected | denied | failed (with its reason).
	 */
	public static function complete( $query ) {
		$state = isset( $query['state'] ) && is_string( $query['state'] ) ? $query['state'] : '';
		if ( '' === $state ) {
			return self::failed( 'The connection did not come back with its state.' );
		}
		$sealed = get_transient( self::attempt_key( $state ) );
		delete_transient( self::attempt_key( $state ) );
		$verifier = self::unseal( $sealed );
		if ( null === $verifier ) {
			return self::failed( 'This connection has expired or was already used. Start connecting again from the plugin.' );
		}
		$error = isset( $query['error'] ) && is_string( $query['error'] ) ? $query['error'] : '';
		if ( 'access_denied' === $error ) {
			return array( 'status' => 'denied' );
		}
		$code = isset( $query['code'] ) && is_string( $query['code'] ) ? $query['code'] : '';
		if ( '' !== $error || '' === $code ) {
			return self::failed( 'Vizbl did not connect the store (' . ( '' !== $error ? $error : 'no code' ) . ').' );
		}
		$grant = self::exchange( $code, $verifier );
		if ( ! self::succeeded( $grant ) || empty( $grant['body']['store_key'] ) || ! is_string( $grant['body']['store_key'] ) ) {
			return self::failed( 'Vizbl did not confirm the connection: ' . self::reason( $grant ) );
		}
		$secret  = $grant['body']['store_key'];
		$account = self::call( 'GET', self::ACCOUNT, null, $secret );
		if ( ! self::succeeded( $account ) ) {
			return self::given_back( 'Vizbl did not open the account to the new connection: ' . self::reason( $account ) . '.', $secret );
		}
		// Before the connection is kept: a store that cannot hold its buttons is not left connected without
		// them, with nothing to switch on and no way to get them but connecting again.
		$issued = array();
		foreach ( self::items( $grant['body'], 'publishable_keys' ) as $key ) {
			if ( is_array( $key ) && isset( $key['product_type'] ) && is_string( $key['product_type'] ) ) {
				$issued[] = $key['product_type'];
			}
		}
		try {
			Vizbl_Button_Buttons::create_defaults( $issued );
		} catch ( Vizbl_Button_Error $e ) {
			return self::given_back( $e->getMessage(), $secret );
		}
		update_option(
			self::OPTION,
			array(
				'secret'       => self::seal( $secret ),
				'connected_at' => gmdate( 'Y-m-d\TH:i:s.v\Z' ),
				'account'      => self::pick_account( $account['body'] ),
				'store_id'     => isset( $grant['body']['store_id'] ) ? (string) $grant['body']['store_id'] : '',
			),
			'no'
		);
		try {
			self::sync();
		} catch ( Vizbl_Button_Error $e ) {
			return self::failed( $e->getMessage() );
		}
		return array( 'status' => 'connected' );
	}

	/**
	 * A connection that cannot be kept: the key Vizbl has just issued is given back, and the merchant is
	 * told when even that did not work, so the access does not stay behind unseen.
	 */
	private static function given_back( $reason, $secret ) {
		$back = self::call( 'DELETE', self::CONNECTION, null, $secret );
		return self::failed( self::succeeded( $back ) ? $reason : $reason . ' The access given to this store could not be withdrawn: remove it in the Vizbl settings.' );
	}

	/** wp-admin/admin-post.php?action=…: the page the popup lands on; it says what happened and closes. */
	public static function callback() {
		if ( ! current_user_can( 'manage_woocommerce' ) ) {
			wp_die( esc_html__( 'Sign in as a store manager, then connect again.', 'vizbl' ), '', array( 'response' => 403 ) );
		}
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- the request comes from Vizbl: its one-time state is the proof, checked in complete().
		$outcome = self::complete( wp_unslash( $_GET ) );
		$brand   = VIZBL_BUTTON_BRAND;
		if ( 'connected' === $outcome['status'] ) {
			$title = sprintf( '%s connected', $brand );
			$body  = 'You can close this window.';
		} elseif ( 'denied' === $outcome['status'] ) {
			$title = 'Connection cancelled';
			$body  = 'Nothing was connected. You can close this window.';
		} else {
			$title = sprintf( '%s was not connected', $brand );
			$body  = $outcome['reason'] . ' Close this window and try again from the plugin.';
		}
		status_header( 'failed' === $outcome['status'] ? 400 : 200 );
		nocache_headers();
		printf(
			'<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>%1$s</title></head><body style="font:16px/1.5 system-ui,sans-serif;margin:3rem auto;max-width:28rem;padding:0 1.5rem"><h1 style="font-size:1.25rem">%1$s</h1><p>%2$s</p>%3$s</body></html>',
			esc_html( $title ),
			esc_html( $body ),
			'failed' === $outcome['status'] ? '' : '<script>window.close()</script>'
		);
		exit;
	}

	/* ---------------- the connected account ---------------- */

	private static function text( $from, $field ) {
		return isset( $from[ $field ] ) && is_scalar( $from[ $field ] ) ? (string) $from[ $field ] : '';
	}

	private static function items( $from, $field ) {
		return isset( $from[ $field ] ) && is_array( $from[ $field ] ) ? array_values( $from[ $field ] ) : array();
	}

	private static function part( $from, $field ) {
		return isset( $from[ $field ] ) && is_array( $from[ $field ] ) ? $from[ $field ] : array();
	}

	/** The account in the shape the admin reads (VizblAccount); a missing field becomes an empty value. */
	private static function pick_account( $a ) {
		$company = self::part( $a, 'company' );
		$key     = self::part( $a, 'key' );
		$balance = self::part( $a, 'balance' );
		return array(
			'company'       => array(
				'company_id'         => self::text( $company, 'company_id' ),
				'name'               => self::text( $company, 'name' ),
				'status'             => self::text( $company, 'status' ),
				'connected_products' => array_map( 'strval', self::items( $company, 'connected_products' ) ),
			),
			'key'           => array( 'product_type' => self::text( $key, 'product_type' ), 'scopes' => array_map( 'strval', self::items( $key, 'scopes' ) ) ),
			'balance'       => array( 'remaining' => (float) self::text( $balance, 'remaining' ), 'reserved' => (float) self::text( $balance, 'reserved' ) ),
			'subscriptions' => array_map(
				function ( $s ) {
					$s    = is_array( $s ) ? $s : array();
					$plan = self::part( $s, 'plan' );
					return array( 'product_type' => self::text( $s, 'product_type' ), 'status' => self::text( $s, 'status' ), 'plan' => array( 'name' => self::text( $plan, 'name' ), 'is_free' => ! empty( $plan['is_free'] ) ) );
				},
				self::items( $a, 'subscriptions' )
			),
		);
	}

	/** Developer API product_type of one of our key ids. */
	public static function product_type( $key_id ) {
		return 0 === strpos( $key_id, 'ai-try-on:' ) ? 'ai-try-on' : $key_id;
	}

	/**
	 * Refresh the account, make sure the store's hosts are allowed and that every widget the buttons
	 * use has its public key. Vizbl keeps the keys and the hosts for the store: a step it refuses is
	 * reported in the sync, not failed.
	 */
	public static function sync() {
		$problems = array();
		$sync     = array( 'at' => gmdate( 'Y-m-d\TH:i:s.v\Z' ), 'domains' => array( 'all' => array(), 'added' => array() ), 'keys' => array( 'created' => array(), 'reused' => array() ) );
		$account  = self::as_store( 'GET', self::ACCOUNT );
		$read     = self::as_store( 'GET', self::CONNECTION );
		$stored   = self::stored();
		if ( self::succeeded( $account ) ) {
			$stored['account'] = self::pick_account( $account['body'] );
		} else {
			$problems[] = 'account: ' . self::reason( $account );
		}

		$issued = array();
		if ( ! self::succeeded( $read ) ) {
			$problems[] = 'connection: ' . self::reason( $read );
		} else {
			$listed  = array_map( 'strtolower', array_map( 'strval', self::items( $read['body'], 'domains' ) ) );
			$missing = array_values( array_diff( Vizbl_Button_Vizbl::domains_for( self::host() ), $listed ) );
			if ( $missing ) {
				$put = self::as_store( 'PUT', self::CONNECTION . '/domains', array( 'domains' => array_merge( $listed, $missing ) ) );
				if ( self::succeeded( $put ) ) {
					$sync['domains'] = array( 'all' => array_map( 'strval', self::items( $put['body'], 'domains' ) ), 'added' => $missing );
				} else {
					$problems[] = 'domains: ' . self::reason( $put );
				}
			} else {
				$sync['domains'] = array( 'all' => $listed, 'added' => array() );
			}
			foreach ( self::items( $read['body'], 'publishable_keys' ) as $key ) {
				if ( is_array( $key ) && '' !== self::text( $key, 'product_type' ) && '' !== self::text( $key, 'key' ) && ! isset( $issued[ $key['product_type'] ] ) ) {
					$issued[ $key['product_type'] ] = $key['key'];
				}
			}
			$settings = Vizbl_Button_Vizbl::settings();
			$need     = array_keys( $settings['keys'] );
			// A hidden button takes its key when the account has one and is no problem while it has none: a
			// connection makes hidden the buttons whose keys it did not issue, and the account may never turn their products on.
			$awaited = array_fill_keys( $need, true );
			foreach ( Vizbl_Button_Buttons::all() as $button ) {
				if ( 'vizbl' === $button['action']['type'] ) {
					$id     = Vizbl_Button_Vizbl::key_id( $button['action'] );
					$need[] = $id;
					if ( 'active' === $button['status'] ) {
						$awaited[ $id ] = true;
					}
				}
			}
			$found = array();
			foreach ( array_values( array_unique( $need ) ) as $id ) {
				$type = self::product_type( $id );
				if ( isset( $issued[ $type ] ) ) {
					$found[ $id ]             = $issued[ $type ];
					$sync['keys']['reused'][] = $id;
				} elseif ( isset( $awaited[ $id ] ) ) {
					$problems[] = "keys: the Vizbl account has no $type product; turn it on in Vizbl, then sync again";
				}
			}
			if ( $found ) {
				Vizbl_Button_Vizbl::set_keys( $found );
			}
		}
		$sync['problems']    = $problems;
		$stored['last_sync'] = $sync;
		// Kept only while the store is still connected: a call above may have ended the connection.
		if ( null !== self::secret() ) {
			update_option( self::OPTION, $stored, 'no' );
			// Vizbl shows a button for a store product it knows (VZ-2299).
			Vizbl_Button_Store_Catalog::queue_all();
		}
		return $sync;
	}

	/**
	 * Forget the key. Its connection ends in Vizbl first (the key is revoked, the hosts it added
	 * leave the allowed domains); while Vizbl cannot confirm that, the store stays connected.
	 */
	public static function disconnect() {
		$secret = self::secret();
		if ( null !== $secret ) {
			$answer = self::call( 'DELETE', self::CONNECTION, null, $secret );
			// 401, 403 and 404 leave nothing to withdraw: the key is revoked already, or is not a store's.
			if ( ! self::succeeded( $answer ) && ! in_array( $answer['status'], array( 401, 403, 404 ), true ) ) {
				throw self::unavailable( 'Vizbl did not end the connection (' . self::reason( $answer ) . '). Try again in a minute.' ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped
			}
		}
		self::forget();
		return self::state();
	}

	/** The plugin is deleted: its key must not keep working in the account. One try, nothing to report to. */
	public static function uninstall() {
		$secret = self::secret();
		if ( null !== $secret ) {
			self::call( 'DELETE', self::CONNECTION, null, $secret );
		}
		self::forget();
	}
}
