<?php
defined( 'ABSPATH' ) || exit;

/**
 * Presets (format buttonaut/1.0) and the connect flow — the same rules as packages/preset and
 * Cloud's connect.ts: fetch over https from a public host, validate, show the card, then on
 * approval create the connection and its button, and hand the service a one-time code it
 * exchanges for the key (never copied by the merchant).
 */
class Vizbl_Button_Preset {
	const FORMAT       = 'buttonaut/1.0';
	const MAX_BYTES    = 65536;
	const INTENT_TTL   = 1800;
	const CODE_TTL     = 600;

	private static function https_host( $url ) {
		if ( ! is_string( $url ) ) {
			return null;
		}
		$u = wp_parse_url( $url );
		if ( ! $u || 'https' !== ( isset( $u['scheme'] ) ? $u['scheme'] : '' ) || isset( $u['user'] ) || isset( $u['pass'] ) || empty( $u['host'] ) ) {
			return null;
		}
		return strtolower( $u['host'] );
	}

	public static function host_within( $host, $domain ) {
		return $host === $domain || substr( $host, -strlen( '.' . $domain ) ) === '.' . $domain;
	}

	/** @return array{ok: bool, errors?: string[], preset?: array, ast?: array, required?: string[], script_hosts?: string[]} */
	public static function validate( $p ) {
		$errors = array();
		$err    = function ( $m ) use ( &$errors ) {
			$errors[] = $m;
		};
		if ( ! is_array( $p ) || array_values( $p ) === $p ) {
			return array( 'ok' => false, 'errors' => array( 'preset must be a JSON object' ) );
		}
		$name_re = '/^[a-z][a-z0-9_]{0,31}$/';
		$host_re = '/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/';
		if ( ( isset( $p['format'] ) ? $p['format'] : null ) !== self::FORMAT ) {
			$err( 'format must be "' . self::FORMAT . '"' );
		}
		if ( ! isset( $p['id'] ) || ! is_string( $p['id'] ) || ! preg_match( '/^[a-z0-9][a-z0-9-]{1,62}$/', $p['id'] ) ) {
			$err( 'id must be 2–63 chars: lowercase letters, digits, "-"' );
		}
		if ( ! isset( $p['name'] ) || ! is_string( $p['name'] ) || '' === trim( $p['name'] ) || strlen( $p['name'] ) > 80 ) {
			$err( 'name is required (≤ 80 chars)' );
		}
		$pub    = isset( $p['publisher'] ) && is_array( $p['publisher'] ) ? $p['publisher'] : null;
		$domain = $pub && isset( $pub['domain'] ) && is_string( $pub['domain'] ) ? strtolower( $pub['domain'] ) : '';
		if ( ! $pub || ! isset( $pub['name'] ) || ! is_string( $pub['name'] ) || '' === trim( $pub['name'] ) ) {
			$err( 'publisher.name is required' );
		}
		if ( ! preg_match( $host_re, $domain ) ) {
			$err( 'publisher.domain must be a hostname like example.com' );
		}
		$on_publisher = function ( $url, $field ) use ( $domain, $err ) {
			$host = self::https_host( $url );
			if ( ! $host ) {
				$err( "$field must be an https URL" );
			} elseif ( $domain && ! self::host_within( $host, $domain ) ) {
				$err( "$field must be on $domain or its subdomain" );
			}
			return $host;
		};
		if ( $pub && isset( $pub['support'] ) ) {
			$on_publisher( $pub['support'], 'publisher.support' );
		}
		$button = isset( $p['button'] ) && is_array( $p['button'] ) ? $p['button'] : null;
		if ( ! $button || ! isset( $button['label'] ) || ! is_string( $button['label'] ) || '' === trim( $button['label'] ) || mb_strlen( $button['label'] ) > 60 ) {
			$err( 'button.label is required (≤ 60 chars)' );
		}

		$decls = array();
		if ( isset( $p['data'] ) ) {
			if ( ! is_array( $p['data'] ) || count( $p['data'] ) > 50 ) {
				$err( 'data must be an array of at most 50 declarations' );
			} else {
				foreach ( array_values( $p['data'] ) as $i => $d ) {
					if ( ! is_array( $d ) ) {
						$err( "data[$i] must be an object" );
						continue;
					}
					$ns  = isset( $d['namespace'] ) ? $d['namespace'] : null;
					$key = isset( $d['key'] ) ? $d['key'] : null;
					if ( ! is_string( $ns ) || ! preg_match( $name_re, $ns ) ) {
						$err( "data[$i].namespace must match " . $name_re );
					}
					if ( ! is_string( $key ) || ! preg_match( $name_re, $key ) ) {
						$err( "data[$i].key must match " . $name_re );
					}
					if ( ! in_array( isset( $d['owner'] ) ? $d['owner'] : null, array( 'shop', 'product', 'variant' ), true ) ) {
						$err( "data[$i].owner must be one of shop, product, variant" );
					}
					if ( ! in_array( isset( $d['type'] ) ? $d['type'] : null, array( 'string', 'url', 'number', 'boolean' ), true ) ) {
						$err( "data[$i].type must be one of string, url, number, boolean" );
					}
					$full = "$ns.$key";
					if ( isset( $decls[ $full ] ) ) {
						$err( "data key \"$full\" is declared twice" );
					}
					$decls[ $full ] = $d;
				}
			}
		}

		$ast          = null;
		$required     = array();
		$script_hosts = array();
		$a            = isset( $p['action'] ) && is_array( $p['action'] ) ? $p['action'] : null;
		$type         = $a && isset( $a['type'] ) ? $a['type'] : null;
		if ( ! $a ) {
			$err( 'action is required' );
		} elseif ( 'widget' === $type ) {
			$allowed = array();
			if ( isset( $a['script_domains'] ) && ! is_array( $a['script_domains'] ) ) {
				$err( 'action.script_domains must be an array' );
			}
			foreach ( isset( $a['script_domains'] ) && is_array( $a['script_domains'] ) ? array_values( $a['script_domains'] ) : array() as $i => $h ) {
				if ( ! is_string( $h ) || ! preg_match( $host_re, $h ) ) {
					$err( "action.script_domains[$i] must be a hostname" );
				} elseif ( $domain && ! self::host_within( $h, $domain ) ) {
					$err( "action.script_domains[$i] must be $domain or its subdomain" );
				} else {
					$allowed[ $h ] = true;
				}
			}
			$host = $on_publisher( isset( $a['script'] ) ? $a['script'] : null, 'action.script' );
			if ( $host ) {
				$script_hosts[] = $host;
				if ( $allowed && ! isset( $allowed[ $host ] ) && $host !== $domain ) {
					$err( "action.script host $host is not listed in script_domains" );
				}
			}
			foreach ( array( 'load' => array( 'click', 'visible', 'idle' ), 'open' => array( 'redispatch', 'call', 'event' ), 'consent' => array( 'essential', 'functional', 'marketing' ) ) as $f => $ok ) {
				if ( isset( $a[ $f ] ) && ! in_array( $a[ $f ], $ok, true ) ) {
					$err( "action.$f must be " . implode( ', ', array_slice( $ok, 0, -1 ) ) . ' or ' . end( $ok ) );
				}
			}
			if ( isset( $a['open'] ) && 'call' === $a['open'] && ( ! isset( $a['open_fn'] ) || ! is_string( $a['open_fn'] ) || ! preg_match( '/^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/', $a['open_fn'] ) ) ) {
				$err( 'action.open_fn must be a global function name when open is "call"' );
			}
			if ( isset( $a['open'] ) && 'event' === $a['open'] && ( ! isset( $a['open_event'] ) || ! is_string( $a['open_event'] ) || ! preg_match( '/^[a-z0-9:_-]{1,64}$/i', $a['open_event'] ) ) ) {
				$err( 'action.open_event must be an event name when open is "event"' );
			}
			if ( ! isset( $a['template'] ) || ! is_string( $a['template'] ) ) {
				$err( 'action.template is required for widget actions' );
			} else {
				try {
					$ast = Vizbl_Button_Template::parse_template( $a['template'] );
					foreach ( Vizbl_Button_Template::placeholders( $ast ) as $ph ) {
						if ( 0 !== strpos( $ph, 'data.' ) ) {
							continue;
						}
						$d = isset( $decls[ substr( $ph, 5 ) ] ) ? $decls[ substr( $ph, 5 ) ] : null;
						if ( ! $d ) {
							$err( "template uses $ph, which is not declared in data[]" );
						} elseif ( empty( $d['public'] ) ) {
							$err( "template uses $ph, but it is not marked \"public\": true" );
						} elseif ( ! empty( $d['required'] ) ) {
							$required[] = $ph;
						}
					}
				} catch ( Vizbl_Button_Error $e ) {
					$err( 'action.template: ' . $e->getMessage() );
				}
			}
		} elseif ( in_array( $type, array( 'page', 'file', 'link' ), true ) ) {
			if ( ! self::https_host( isset( $a['url'] ) ? $a['url'] : null ) ) {
				$err( 'action.url must be an https URL' );
			}
		} else {
			$err( 'action.type must be page, file, link or widget' );
		}

		if ( isset( $p['rule'] ) ) {
			if ( ! is_array( $p['rule'] ) ) {
				$err( 'rule must be an object' );
			} elseif ( isset( $p['rule']['data_present'] ) ) {
				$k = $p['rule']['data_present'];
				if ( ! is_string( $k ) || ! isset( $decls[ $k ] ) ) {
					$err( 'rule.data_present must reference a declared data key' );
				} elseif ( empty( $decls[ $k ]['public'] ) ) {
					$err( 'rule.data_present must reference a public data key' );
				} elseif ( ! in_array( "data.$k", $required, true ) ) {
					$required[] = "data.$k";
				}
			}
		}

		if ( isset( $p['connection'] ) ) {
			$c = $p['connection'];
			if ( ! is_array( $c ) || ! isset( $c['scopes'] ) || ! is_array( $c['scopes'] ) || ! $c['scopes'] ) {
				$err( 'connection.scopes must be a non-empty array' );
			} else {
				$bad = array_diff( $c['scopes'], Vizbl_Button_Connections::SCOPES );
				if ( $bad ) {
					$err( 'unknown scopes: ' . implode( ', ', $bad ) );
				}
				if ( $decls && ! in_array( 'data:write', $c['scopes'], true ) ) {
					$err( 'data[] is declared, so connection.scopes must include data:write' );
				}
				if ( isset( $c['redirect_uri'] ) ) {
					$on_publisher( $c['redirect_uri'], 'connection.redirect_uri' );
				}
				if ( isset( $c['webhook_url'] ) ) {
					$on_publisher( $c['webhook_url'], 'connection.webhook_url' );
				}
				if ( in_array( 'events:subscribe', $c['scopes'], true ) && ! isset( $c['webhook_url'] ) ) {
					$err( 'events:subscribe requires connection.webhook_url' );
				}
			}
		} elseif ( $decls ) {
			$err( 'data[] requires a connection with data:write' );
		}

		if ( $errors ) {
			return array( 'ok' => false, 'errors' => $errors );
		}
		return array( 'ok' => true, 'preset' => $p, 'ast' => $ast, 'required' => $required, 'script_hosts' => $script_hosts );
	}

	/** Fetch a preset: https on the default port, a public host, no redirects, ≤ 64 KB. */
	public static function fetch( $url ) {
		$u = wp_parse_url( $url );
		if ( ! $u || 'https' !== ( isset( $u['scheme'] ) ? $u['scheme'] : '' ) || isset( $u['user'] ) || isset( $u['pass'] ) || ( isset( $u['port'] ) && 443 !== (int) $u['port'] ) ) {
			throw Vizbl_Button_Error::invalid( 'preset URL must be https on the default port' );
		}
		// wp_safe_remote_get refuses private and local addresses (reject_unsafe_urls).
		$r = wp_safe_remote_get( $url, array( 'timeout' => 5, 'redirection' => 0, 'headers' => array( 'accept' => 'application/json' ), 'limit_response_size' => self::MAX_BYTES + 1 ) );
		if ( is_wp_error( $r ) ) {
			throw Vizbl_Button_Error::invalid( 'could not fetch the preset' );
		}
		$code = (int) wp_remote_retrieve_response_code( $r );
		if ( $code < 200 || $code >= 300 ) {
			throw Vizbl_Button_Error::invalid( 'preset URL answered HTTP ' . $code ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped -- becomes a JSON error message, never printed as HTML.
		}
		$body = wp_remote_retrieve_body( $r );
		if ( strlen( $body ) > self::MAX_BYTES ) {
			throw Vizbl_Button_Error::invalid( 'preset is too large' );
		}
		$json = json_decode( $body, true );
		if ( null === $json ) {
			throw Vizbl_Button_Error::invalid( 'preset is not valid JSON' );
		}
		return $json;
	}

	public static function to_button( $v ) {
		$a     = $v['preset']['action'];
		$s     = isset( $v['preset']['button']['style'] ) ? $v['preset']['button']['style'] : array();
		$keep  = array( 'Vizbl_Button_Buttons', 'not_null' );
		if ( 'widget' === $a['type'] ) {
			$action = array_filter( array( 'type' => 'widget', 'script' => $a['script'], 'ast' => $v['ast'], 'load' => isset( $a['load'] ) ? $a['load'] : null, 'open' => isset( $a['open'] ) ? $a['open'] : null, 'open_fn' => isset( $a['open_fn'] ) ? $a['open_fn'] : null, 'open_event' => isset( $a['open_event'] ) ? $a['open_event'] : null, 'consent' => isset( $a['consent'] ) ? $a['consent'] : null ), $keep );
		} elseif ( 'page' === $a['type'] ) {
			$action = array_filter( array( 'type' => 'page', 'url' => array( $a['url'] ), 'size' => isset( $a['size'] ) ? $a['size'] : null ), $keep );
		} elseif ( 'file' === $a['type'] ) {
			$action = array( 'type' => 'file', 'url' => array( $a['url'] ) );
		} else {
			$action = array_filter( array( 'type' => 'link', 'url' => array( $a['url'] ), 'target' => isset( $a['target'] ) ? $a['target'] : null ), $keep );
		}
		return array(
			'name'     => $v['preset']['name'],
			'label'    => $v['preset']['button']['label'],
			'action'   => $action,
			'required' => $v['required'],
			'rule'     => array( 'all' => true ),
			'style'    => array_filter( array( 'look' => isset( $s['look'] ) ? $s['look'] : null, 'width' => isset( $s['width'] ) ? $s['width'] : null ), $keep ),
		);
	}

	public static function card( $v ) {
		$p      = $v['preset'];
		$scopes = isset( $p['connection']['scopes'] ) ? $p['connection']['scopes'] : array();
		return array(
			'name'         => $p['name'],
			'publisher'    => $p['publisher'],
			'reads'        => in_array( 'products:read', $scopes, true ) ? array( 'Products: title, handle, images, variants with options. No customer or order data.' ) : array(),
			'writes'       => array_map( function ( $d ) { return array( 'key' => $d['namespace'] . '.' . $d['key'], 'owner' => $d['owner'], 'public' => ! empty( $d['public'] ) ); }, isset( $p['data'] ) ? $p['data'] : array() ),
			'events'       => in_array( 'events:subscribe', $scopes, true ) ? array( 'products/create', 'products/update', 'products/delete' ) : array(),
			'button'       => array( 'label' => $p['button']['label'], 'action' => $p['action']['type'], 'shows_when' => isset( $p['rule']['data_present'] ) ? $p['rule']['data_present'] : null ),
			'script_hosts' => $v['script_hosts'],
			'consent'      => 'widget' === $p['action']['type'] ? ( isset( $p['action']['consent'] ) ? $p['action']['consent'] : 'essential' ) : null,
			'keyless'      => ! empty( $p['connection']['redirect_uri'] ),
		);
	}

	/* ---------------- flow ---------------- */

	public static function preview( $url, $state ) {
		if ( null !== $state && ( ! is_string( $state ) || strlen( $state ) > 512 ) ) {
			throw Vizbl_Button_Error::invalid( 'state must be a string up to 512 chars' );
		}
		$json = self::fetch( $url );
		$v    = self::validate( $json );
		if ( ! $v['ok'] ) {
			throw Vizbl_Button_Error::invalid( 'preset is invalid: ' . implode( '; ', $v['errors'] ) ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped -- becomes a JSON error message, never printed as HTML.
		}
		$host   = strtolower( (string) wp_parse_url( $url, PHP_URL_HOST ) );
		$domain = strtolower( $v['preset']['publisher']['domain'] );
		if ( ! self::host_within( $host, $domain ) ) {
			throw Vizbl_Button_Error::invalid( 'preset must be served from ' . $domain ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped -- becomes a JSON error message, never printed as HTML.
		}
		$intent = wp_generate_uuid4();
		set_transient( 'vizbl_button_intent_' . $intent, array( 'preset' => $json, 'state' => $state ), self::INTENT_TTL );
		return array( 'intent_id' => $intent, 'card' => self::card( $v ) );
	}

	public static function approve( $intent_id ) {
		$key    = 'vizbl_button_intent_' . preg_replace( '/[^0-9a-f-]/', '', (string) $intent_id );
		$intent = get_transient( $key );
		if ( ! $intent ) {
			throw Vizbl_Button_Error::not_found( 'connect request not found or expired' );
		}
		delete_transient( $key );
		$v = self::validate( $intent['preset'] ); // re-validate: rules may have tightened since preview
		if ( ! $v['ok'] ) {
			throw Vizbl_Button_Error::invalid( 'preset is invalid: ' . implode( '; ', $v['errors'] ) ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped -- becomes a JSON error message, never printed as HTML.
		}
		$p       = $v['preset'];
		$c       = isset( $p['connection'] ) ? $p['connection'] : array();
		$created = Vizbl_Button_Connections::create( $p['name'], isset( $c['scopes'] ) ? $c['scopes'] : array(), isset( $p['data'] ) ? $p['data'] : array(), isset( $c['webhook_url'] ) ? $c['webhook_url'] : null, $p['publisher']['domain'] );
		$button  = Vizbl_Button_Buttons::create( self::to_button( $v ), $created['connection']['id'] );
		if ( empty( $c['redirect_uri'] ) ) {
			return array( 'connection_id' => $created['connection']['id'], 'button_id' => $button['id'], 'key' => $created['key'], 'webhook_secret' => $created['webhook_secret'] );
		}
		$code = rtrim( strtr( base64_encode( random_bytes( 32 ) ), '+/', '-_' ), '=' ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_encode
		set_transient( 'vizbl_button_code_' . hash( 'sha256', $code ), array( 'connection_id' => $created['connection']['id'], 'redirect_uri' => $c['redirect_uri'] ), self::CODE_TTL );
		$args = array( 'code' => $code );
		if ( $intent['state'] ) {
			$args['state'] = $intent['state'];
		}
		return array( 'connection_id' => $created['connection']['id'], 'button_id' => $button['id'], 'redirect_url' => add_query_arg( array_map( 'rawurlencode', $args ), $c['redirect_uri'] ) );
	}

	/** One-time code → a fresh key (the one issued at approval was never shown to anyone). */
	public static function exchange( $code, $redirect_uri ) {
		if ( ! is_string( $code ) || strlen( $code ) < 20 || strlen( $code ) > 100 ) {
			throw Vizbl_Button_Error::invalid( 'invalid code' );
		}
		$tkey = 'vizbl_button_code_' . hash( 'sha256', $code );
		$row  = get_transient( $tkey );
		if ( ! $row ) {
			throw Vizbl_Button_Error::invalid( 'invalid code' );
		}
		delete_transient( $tkey ); // single use
		if ( null !== $redirect_uri && $redirect_uri !== $row['redirect_uri'] ) {
			throw Vizbl_Button_Error::invalid( 'redirect_uri does not match' );
		}
		$key  = Vizbl_Button_Connections::rotate( $row['connection_id'] );
		$host = wp_parse_url( home_url(), PHP_URL_HOST );
		return array(
			'key'            => $key,
			'webhook_secret' => Vizbl_Button_Connections::secret( $row['connection_id'] ),
			'connection_id'  => $row['connection_id'],
			'api_base'       => untrailingslashit( rest_url( 'vizbl-button' ) ), // services call this store directly
			'shop'           => array( 'id' => 'woocommerce', 'platform' => 'woocommerce', 'domain' => $host ),
		);
	}
}
