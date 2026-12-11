<?php
defined( 'ABSPATH' ) || exit;

/**
 * Billing as the admin shows it (VZ-2517), as packages/cloud/src/vizbl-billing.ts reads it for the
 * hosted platforms: the offer Vizbl makes this store, with the store key:
 *   GET /developer-api/billing/offer
 * A WooCommerce store pays Vizbl directly (a card through Stripe), never through its platform, so
 * nothing is paid here: the admin shows the balance and opens the account's billing for this store
 * (`manage_url`, which names the store, so the cabinet takes a card even when the same account pays
 * through Shopify for another store).
 */
class Vizbl_Button_Billing {
	const OFFER = '/developer-api/billing/offer';
	/** Vizbl's product types of wall art: its plans are left out while the site does not offer it (VZ-2518). */
	const WALLART_TYPES = array( 'wallart', 'wallart-shopify' );

	public static function offer() {
		$answer = Vizbl_Button_Store_Connection::as_store( 'GET', self::OFFER );
		$status = $answer['status'];
		if ( 404 === $status ) {
			throw Vizbl_Button_Error::not_found( 'Billing: not found in Vizbl' );
		}
		$offer = $answer['body'];
		if ( $status < 200 || $status >= 300 || ! is_array( $offer ) || ! isset( $offer['balance'], $offer['auto_top_up'], $offer['shopify_subscription'] ) ) {
			throw new Vizbl_Button_Error( 'unavailable', 'Vizbl cannot be reached right now. Try again in a minute.', 503 );
		}
		if ( isset( $offer['assigned_plans'] ) && is_array( $offer['assigned_plans'] ) && ! Vizbl_Button_Vizbl::wallart_enabled() ) {
			$offer['assigned_plans'] = array_values(
				array_filter(
					$offer['assigned_plans'],
					function ( $plan ) {
						return ! ( is_array( $plan ) && isset( $plan['product_type'] ) && in_array( $plan['product_type'], self::WALLART_TYPES, true ) );
					}
				)
			);
		}
		// A backend that does not name them yet answers without these fields, as Cloud reads them.
		$defaults = array(
			'billing_mode' => 'tokens',
			'fixed_plan'   => null,
			'usage'        => null,
		);
		foreach ( $defaults as $field => $value ) {
			if ( ! array_key_exists( $field, $offer ) ) {
				$offer[ $field ] = $value;
			}
		}
		if ( is_array( $offer['shopify_subscription'] ) ) {
			$offer['shopify_subscription'] += array(
				'plan_id'  => null,
				'store_id' => null,
			);
		}
		return array_merge(
			$offer,
			array(
				'can_pay_here'           => false,
				'auto_top_up_here'       => false,
				'usage_charge_here'      => false,
				'auto_top_up_elsewhere'  => false,
				'auto_top_up_joins_plan' => false,
			)
		);
	}
}
