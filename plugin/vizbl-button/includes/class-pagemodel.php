<?php
defined( 'ABSPATH' ) || exit;

/** The storefront page model (packages/runtime/src/model.ts) for one product — same as Cloud's buildPageModel. */
class Vizbl_Button_PageModel {

	/** Merchant fields the shown buttons use: "ns.key" for products and variants. */
	private static function used_fields( $buttons ) {
		$out  = array( 'product' => array(), 'variant' => array() );
		$add  = function ( $path ) use ( &$out ) {
			if ( preg_match( '/^(product|variant)\.fields\.([^.]+\.[^.]+)$/', $path, $m ) ) {
				$out[ $m[1] ][ $m[2] ] = true;
			}
		};
		foreach ( $buttons as $b ) {
			foreach ( (array) $b['required'] as $r ) {
				$add( $r );
			}
			$a = $b['action'];
			if ( 'vizbl' !== $a['type'] && 'widget' !== $a['type'] ) {
				foreach ( array_merge( (array) $a['url'], isset( $a['filename'] ) ? (array) $a['filename'] : array() ) as $p ) {
					if ( is_array( $p ) ) {
						$add( $p['p'] );
					}
				}
			}
		}
		return $out;
	}

	private static function nest( $flat, $only ) {
		$out = array();
		foreach ( $flat as $k => $v ) {
			if ( ! isset( $only[ $k ] ) ) {
				continue;
			}
			list( $ns, $key ) = explode( '.', $k, 2 );
			$out[ $ns ][ $key ] = $v;
		}
		return $out;
	}

	public static function build( $product_id ) {
		$p = Vizbl_Button_Catalog::get( $product_id, true );
		if ( ! $p ) {
			return null;
		}
		$vizbl = Vizbl_Button_Vizbl::settings();
		$shown = array();
		foreach ( Vizbl_Button_Buttons::all() as $b ) {
			if ( 'active' !== $b['status'] || ! Vizbl_Button_Buttons::rule_matches( $b['rule'], $p ) ) {
				continue;
			}
			// A Vizbl button without a public key for its widget cannot activate: left out until the key is set.
			$action = Vizbl_Button_Vizbl::with_key( $b['action'], $vizbl );
			if ( null === $action ) {
				continue;
			}
			$b['action'] = $action;
			$shown[]     = $b;
		}
		$used     = self::used_fields( $shown );
		$fields   = self::nest( $p['fields'], $used['product'] );
		$product  = array(
			'id'     => $p['id'],
			'title'  => $p['title'],
			'handle' => $p['handle'],
			'url'    => $p['url'],
		);
		// A product without a picture has no image in the model, as in Cloud's.
		if ( isset( $p['images'][0] ) ) {
			$product['image'] = $p['images'][0]['url'];
		}
		$product['variants'] = array_map(
			function ( $v ) {
				return array_filter( array( 'id' => $v['id'], 'sku' => $v['sku'], 'title' => $v['title'], 'option' => $v['options'] ), array( 'Vizbl_Button_Buttons', 'not_null' ) );
			},
			$p['variants']
		);
		if ( $fields ) {
			$product['fields'] = $fields;
		}
		$model = array(
			'v'        => 1,
			'platform' => 'woocommerce',
			'shop'     => array( 'domain' => wp_parse_url( home_url(), PHP_URL_HOST ), 'locale' => substr( get_locale(), 0, 2 ), 'currency' => get_woocommerce_currency() ),
			'product'  => $product,
			'data'     => Vizbl_Button_Data::public_for_product( $p['id'], array_map( function ( $v ) { return $v['id']; }, $p['variants'] ) ),
			'buttons'  => array_map(
				function ( $b ) {
					// A look or width the merchant did not choose is left out, as in Cloud's model.
					$button = array_filter(
						array( 'id' => $b['id'], 'label' => $b['label'], 'look' => isset( $b['style']->look ) ? $b['style']->look : null, 'width' => isset( $b['style']->width ) ? $b['style']->width : null, 'required' => $b['required'], 'action' => $b['action'] ),
						array( 'Vizbl_Button_Buttons', 'not_null' )
					);
					// The custom look's values go with the button only when it uses that look; an icon goes with any look.
					if ( isset( $b['style']->look, $b['style']->custom ) && 'custom' === $b['style']->look ) {
						$button['custom'] = $b['style']->custom;
					}
					if ( isset( $b['style']->icon ) ) {
						$button['icon'] = $b['style']->icon;
					}
					if ( isset( $b['style']->css ) ) {
						$button['css'] = $b['style']->css;
					}
					return $button;
				},
				$shown
			),
		);
		// The storefront gets the placement the merchant chose, or floating until they choose: nothing saved, or a saved
		// one with no mode the plugin knows, counts as never chosen (VZ-2300).
		$placement          = Vizbl_Button_Storefront::storefront_placement();
		$model['placement'] = array_intersect_key( $placement, array( 'mode' => 1, 'selector' => 1 ) );

		$model['beacon'] = rest_url( 'vizbl-button/v1/e' );
		$cdn             = apply_filters( 'vizbl_button_widget_cdn', '' );
		if ( $cdn ) {
			$model['vizbl'] = array( 'cdn' => $cdn );
		}
		return $model;
	}
}
