<?php
defined( 'ABSPATH' ) || exit;

/** Text with {{ placeholders }} — the same rules as packages/template (parseText). */
class Vizbl_Button_Template {
	const PATH = '/^(product|variant|shop|data)(\.[A-Za-z0-9_-]+)+$|^label$/';

	/** @return array<int, string|array{p: string}> */
	public static function parse_text( $raw ) {
		if ( strlen( $raw ) > 2048 ) {
			throw Vizbl_Button_Error::invalid( 'text is too long' );
		}
		$parts = array();
		$last  = 0;
		if ( preg_match_all( '/\{\{\s*([^{}]*?)\s*\}\}/', $raw, $m, PREG_OFFSET_CAPTURE ) ) {
			foreach ( $m[0] as $i => $whole ) {
				$at = $whole[1];
				if ( $at > $last ) {
					$parts[] = self::decode( substr( $raw, $last, $at - $last ) );
				}
				$path = $m[1][ $i ][0];
				if ( ! preg_match( self::PATH, $path ) ) {
					throw Vizbl_Button_Error::invalid( 'unknown placeholder "{{ ' . $path . ' }}"' ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped -- becomes a JSON error message, never printed as HTML.
				}
				$parts[] = array( 'p' => $path );
				$last    = $at + strlen( $whole[0] );
			}
		}
		if ( $last < strlen( $raw ) ) {
			$parts[] = self::decode( substr( $raw, $last ) );
		}
		foreach ( $parts as $p ) {
			if ( is_string( $p ) && preg_match( '/\{\{|\}\}/', $p ) ) {
				throw Vizbl_Button_Error::invalid( 'unbalanced {{ }}' );
			}
		}
		return $parts;
	}

	public static function to_text( $parts ) {
		$s = '';
		foreach ( (array) $parts as $p ) {
			$s .= is_string( $p ) ? $p : '{{ ' . $p['p'] . ' }}';
		}
		return $s;
	}

	/* ---------------- widget templates (same as packages/template parseTemplate) ---------------- */

	const TAGS            = array( 'button', 'a', 'div', 'span', 'img', 'strong', 'em', 'p' );
	const RESERVED_CUSTOM = array( 'annotation-xml', 'color-profile', 'font-face', 'font-face-src', 'font-face-uri', 'font-face-format', 'font-face-name', 'missing-glyph' );
	const PLAIN_ATTRS     = array( 'class', 'type', 'role', 'title', 'alt', 'href', 'src', 'name', 'value' );

	public static function allowed_tag( $tag ) {
		return in_array( $tag, self::TAGS, true ) || ( preg_match( '/^[a-z][a-z0-9]*-[a-z0-9-]*$/', $tag ) && ! in_array( $tag, self::RESERVED_CUSTOM, true ) );
	}

	public static function allowed_attr( $name, $tag ) {
		if ( in_array( $name, self::PLAIN_ATTRS, true ) || preg_match( '/^data-[a-z0-9][a-z0-9-]*$/', $name ) || preg_match( '/^aria-[a-z]+$/', $name ) ) {
			return true;
		}
		return false !== strpos( $tag, '-' ) && preg_match( '/^[a-z][a-z0-9-]*$/', $name ) && ! preg_match( '/^(on|style$|is$|srcdoc$|formaction$|xmlns|xlink|slot$)/', $name );
	}

	/** Parse a widget template into the AST the runtime renders: {e, a: [[name, parts]], c: [...]}. */
	public static function parse_template( $src ) {
		if ( strlen( $src ) > 4000 ) {
			throw Vizbl_Button_Error::invalid( 'template is too long' );
		}
		if ( preg_match( '/<!--|<!|<\?|<script|<style|<iframe|<object|<embed|<svg|<math/i', $src ) ) {
			throw Vizbl_Button_Error::invalid( 'comments, doctype, script, style and embedded documents are not allowed' );
		}
		$token = '/<\/([a-z][a-z0-9-]*)\s*>|<([a-z][a-z0-9-]*)((?:\s+[^\s=>\/]+(?:\s*=\s*(?:"[^"]*"|\'[^\']*\'))?)*)\s*(\/?)>|([^<]+)|(<)/i';
		$root  = array( 'e' => '#root', 'a' => array(), 'c' => array() );
		$stack = array( &$root );
		$nodes = 0;
		preg_match_all( $token, $src, $all, PREG_SET_ORDER );
		foreach ( $all as $m ) {
			$top = count( $stack ) - 1;
			if ( isset( $m[6] ) && '' !== $m[6] ) {
				throw Vizbl_Button_Error::invalid( 'stray "<"' );
			}
			if ( isset( $m[5] ) && '' !== $m[5] ) {
				if ( 0 === $top ) {
					if ( '' !== trim( $m[5] ) ) {
						throw Vizbl_Button_Error::invalid( 'text outside the root element' );
					}
					continue;
				}
				$stack[ $top ]['c'][] = array( 't' => self::parse_text_raw( $m[5] ) );
				continue;
			}
			if ( '' !== $m[1] ) {
				$tag = strtolower( $m[1] );
				if ( $stack[ $top ]['e'] !== $tag ) {
					throw Vizbl_Button_Error::invalid( 'unexpected </' . $tag . '>' ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped -- becomes a JSON error message, never printed as HTML.
				}
				array_pop( $stack );
				continue;
			}
			$tag = strtolower( $m[2] );
			if ( ! self::allowed_tag( $tag ) ) {
				throw Vizbl_Button_Error::invalid( 'tag <' . $tag . '> is not allowed' ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped -- becomes a JSON error message, never printed as HTML.
			}
			if ( 0 === $top && count( $root['c'] ) > 0 ) {
				throw Vizbl_Button_Error::invalid( 'template must have exactly one root element' );
			}
			if ( count( $stack ) > 4 ) {
				throw Vizbl_Button_Error::invalid( 'template is nested too deeply' );
			}
			if ( ++$nodes > 50 ) {
				throw Vizbl_Button_Error::invalid( 'template has too many elements' );
			}
			$el   = array( 'e' => $tag, 'a' => array(), 'c' => array() );
			$seen = array();
			preg_match_all( '/([^\s=>\/]+)(?:\s*=\s*(?:"([^"]*)"|\'([^\']*)\'))?/', $m[3], $am, PREG_SET_ORDER );
			foreach ( $am as $a ) {
				$name = strtolower( $a[1] );
				if ( ! self::allowed_attr( $name, $tag ) ) {
					throw Vizbl_Button_Error::invalid( 'attribute "' . $name . '" is not allowed on <' . $tag . '>' ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped -- becomes a JSON error message, never printed as HTML.
				}
				if ( isset( $seen[ $name ] ) ) {
					throw Vizbl_Button_Error::invalid( 'duplicate attribute "' . $name . '"' ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped -- becomes a JSON error message, never printed as HTML.
				}
				$seen[ $name ] = true;
				$raw           = isset( $a[2] ) && '' !== $a[2] ? $a[2] : ( isset( $a[3] ) ? $a[3] : '' );
				$value         = self::parse_text_raw( $raw );
				if ( ( 'href' === $name || 'src' === $name ) && isset( $value[0] ) && is_string( $value[0] ) && '' !== $value[0] && ! preg_match( '#^https://[^\s/]#i', trim( $value[0] ) ) ) {
					throw Vizbl_Button_Error::invalid( '"' . $name . '" must start with https://' ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped -- becomes a JSON error message, never printed as HTML.
				}
				$el['a'][] = array( $name, $value );
			}
			$stack[ $top ]['c'][] = $el;
			if ( '' === $m[4] && 'img' !== $tag ) {
				$stack[] = &$stack[ $top ]['c'][ count( $stack[ $top ]['c'] ) - 1 ];
			}
		}
		if ( count( $stack ) !== 1 ) {
			throw Vizbl_Button_Error::invalid( '<' . $stack[ count( $stack ) - 1 ]['e'] . '> is not closed' ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped -- becomes a JSON error message, never printed as HTML.
		}
		if ( empty( $root['c'] ) || ! isset( $root['c'][0]['e'] ) ) {
			throw Vizbl_Button_Error::invalid( 'template must have exactly one root element' );
		}
		return $root['c'][0];
	}

	/** parse_text without the length check (template text and attribute values). */
	private static function parse_text_raw( $raw ) {
		return '' === $raw ? array() : self::parse_text( $raw );
	}

	/** Placeholder paths used anywhere in a template AST. */
	public static function placeholders( $node, &$out = array() ) {
		$scan = function ( $parts ) use ( &$out ) {
			foreach ( $parts as $p ) {
				if ( is_array( $p ) ) {
					$out[ $p['p'] ] = true;
				}
			}
		};
		if ( isset( $node['t'] ) ) {
			$scan( $node['t'] );
		} else {
			foreach ( $node['a'] as $a ) {
				$scan( $a[1] );
			}
			foreach ( $node['c'] as $c ) {
				self::placeholders( $c, $out );
			}
		}
		return array_keys( $out );
	}

	private static function decode( $s ) {
		return strtr( $s, array( '&amp;' => '&', '&lt;' => '<', '&gt;' => '>', '&quot;' => '"', '&#39;' => "'", '&apos;' => "'" ) );
	}
}
