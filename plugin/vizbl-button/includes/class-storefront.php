<?php
defined( 'ABSPATH' ) || exit;

/**
 * Storefront (spec 9): vizbl-button.js only on product pages, the page model printed inline as
 * JSON (no extra request). Until the merchant chooses where the buttons go they float over the
 * product page and the theme gets nothing (VZ-2300). Once chosen: the "Vizbl Button" block or the
 * [vizbl_button] shortcode; in "block" mode on classic themes also the single-product summary
 * hook. Without a place, the runtime puts them after Add to cart or in a floating button.
 */
class Vizbl_Button_Storefront {
	/** The block's name, as blocks/buttons/block.json registers it. */
	const BLOCK          = 'vizbl-button/buttons';
	const SHORTCODE      = 'vizbl_button';
	const SINGLE_PRODUCT = 'single-product';
	/** Where the merchant can put the buttons. */
	const PLACEMENT_MODES = array( 'block', 'after', 'floating' );
	/** Where the buttons go until the merchant chooses: over the product page, the theme untouched (VZ-2300). */
	const UNCHOSEN_MODE = 'floating';

	/** @var bool */
	private static $printed = false;

	public static function init() {
		add_action( 'wp_enqueue_scripts', array( __CLASS__, 'enqueue' ) );
		add_action( 'wp_footer', array( __CLASS__, 'print_model' ), 5 );
		add_action( 'woocommerce_single_product_summary', array( __CLASS__, 'summary_hook' ), 35 );
		add_shortcode( self::SHORTCODE, array( __CLASS__, 'container' ) );
		register_block_type( VIZBL_BUTTON_DIR . 'blocks/buttons', array( 'render_callback' => array( __CLASS__, 'container' ) ) );
	}

	public static function enqueue() {
		if ( ! function_exists( 'is_product' ) || ! is_product() ) {
			return;
		}
		wp_enqueue_script( 'vizbl-button', plugins_url( 'assets/storefront.js', VIZBL_BUTTON_FILE ), array(), VIZBL_BUTTON_VERSION, array( 'in_footer' => true, 'strategy' => 'defer' ) );
	}

	public static function print_model() {
		if ( self::$printed || ! function_exists( 'is_product' ) || ! is_product() ) {
			return;
		}
		$model = Vizbl_Button_PageModel::build( get_queried_object_id() );
		if ( ! $model ) {
			return;
		}
		self::$printed = true;
		// JSON_HEX_* keep "</script>" and friends from closing the tag.
		echo '<script type="application/json" id="buttonaut-model">' . wp_json_encode( $model, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_SLASHES ) . '</script>' . "\n"; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	}

	/** The place the shortcode, the block and the summary hook give the buttons; none until the merchant chose where they go, when they float. */
	public static function container() {
		return null === self::saved_placement() ? '' : '<div data-buttonaut-block class="vizbl-button-block"></div>';
	}

	/**
	 * The placement the merchant chose, or null when none is saved or the saved one has no mode the plugin knows
	 * (saved by an older version, or an option edited by hand): such a one counts as never chosen, and the buttons
	 * float. A selector that is not text is left out.
	 */
	public static function saved_placement() {
		$s         = Vizbl_Button_DB::settings();
		$placement = isset( $s['placement'] ) && is_array( $s['placement'] ) ? $s['placement'] : array();
		if ( ! isset( $placement['mode'] ) || ! in_array( $placement['mode'], self::PLACEMENT_MODES, true ) ) {
			return null;
		}
		if ( isset( $placement['selector'] ) && ! is_string( $placement['selector'] ) ) {
			unset( $placement['selector'] );
		}
		return $placement;
	}

	/** Where the storefront puts the buttons: the placement the merchant chose, or floating until they choose. */
	public static function storefront_placement() {
		$saved = self::saved_placement();
		return null === $saved ? array( 'mode' => self::UNCHOSEN_MODE ) : $saved;
	}

	/** The Single Product template of a block theme, or null when the site has none. */
	private static function single_product_template() {
		$templates = get_block_templates( array( 'slug__in' => array( self::SINGLE_PRODUCT ) ), 'wp_template' );
		return $templates ? $templates[0] : null;
	}

	/**
	 * Where the buttons end up in the active theme, against the placement the merchant chose (null: none yet, when
	 * they float): what packages/cloud/src/theme.ts tells for the hosted platforms. The script loads on every
	 * product page, so the buttons always show somewhere; the open questions are the choice itself and the block
	 * of a block theme, which the merchant adds to the template by hand.
	 */
	public static function theme_report( $placement ) {
		$block_theme = wp_is_block_theme();
		$theme       = (string) wp_get_theme()->get( 'Name' );
		if ( null === $placement ) {
			return array(
				'platform'  => 'woocommerce',
				'theme'     => $theme,
				'placement' => null,
				'works'     => true,
				'where'     => self::UNCHOSEN_MODE,
				'as_chosen' => false,
				'finding'   => 'Buttons show as a floating button until you choose a place for them on product pages.',
				'fix'       => array( 'text' => 'Choose a position on pages in Buttons → Position on pages.' ),
				'details'   => array( 'block_theme' => $block_theme ),
			);
		}
		$where = $placement['mode'];
		$fix   = null;
		if ( 'floating' === $where ) {
			$finding = 'Buttons show as a floating button.';
		} elseif ( 'after' === $where ) {
			$finding = empty( $placement['selector'] ) ? 'Buttons go right after Add to cart.' : 'Buttons go right after the element you chose on the product page.';
		} elseif ( ! $block_theme ) {
			$finding = 'Buttons show in the product summary.';
		} else {
			$template = self::single_product_template();
			if ( $template && self::template_has_block( $template->content ) ) {
				$finding = sprintf( 'The %s block is in the Single Product template.', VIZBL_BUTTON_BRAND );
			} else {
				$where   = 'after';
				$finding = sprintf( 'The Single Product template has no %s block yet, so the buttons go right after Add to cart.', VIZBL_BUTTON_BRAND );
				$editor  = array( 'postType' => 'wp_template' );
				if ( $template ) {
					$editor['postId'] = rawurlencode( $template->id );
				}
				$fix = array(
					'text' => sprintf( 'Open Appearance → Editor → Templates → Single Product and add the %s block where the buttons should be.', VIZBL_BUTTON_BRAND ),
					'link' => add_query_arg( $editor, admin_url( 'site-editor.php' ) ),
				);
			}
		}
		$report = array(
			'platform'  => 'woocommerce',
			'theme'     => $theme,
			'placement' => $placement,
			'works'     => true,
			'where'     => $where,
			'as_chosen' => $where === $placement['mode'],
			'finding'   => $finding,
			'details'   => array( 'block_theme' => $block_theme ),
		);
		if ( $fix ) {
			$report['fix'] = $fix;
		}
		return $report;
	}

	/**
	 * Whether the block is in the template: in its own text, or in a template part, a pattern or a synced
	 * pattern it uses, where the merchant may as well have put it.
	 */
	private static function template_has_block( $content ) {
		$seen = array();
		return self::blocks_have_block( parse_blocks( $content ), $seen );
	}

	/**
	 * @param array $blocks Blocks as parse_blocks() gives them.
	 * @param array $seen   The parts and patterns looked into already: one that uses itself is read once.
	 */
	private static function blocks_have_block( array $blocks, array &$seen ) {
		foreach ( $blocks as $block ) {
			if ( self::BLOCK === $block['blockName'] ) {
				return true;
			}
			$used = self::used_content( $block, $seen );
			if ( null !== $used && self::blocks_have_block( parse_blocks( $used ), $seen ) ) {
				return true;
			}
			if ( ! empty( $block['innerBlocks'] ) && self::blocks_have_block( $block['innerBlocks'], $seen ) ) {
				return true;
			}
		}
		return false;
	}

	/**
	 * The content a template part, a pattern or a synced pattern block brings into the template, or null
	 * for any other block, and for one already read or not found.
	 */
	private static function used_content( array $block, array &$seen ) {
		$attrs = isset( $block['attrs'] ) && is_array( $block['attrs'] ) ? $block['attrs'] : array();
		if ( 'core/template-part' === $block['blockName'] && ! empty( $attrs['slug'] ) ) {
			$id = ( empty( $attrs['theme'] ) ? get_stylesheet() : $attrs['theme'] ) . '//' . $attrs['slug'];
			if ( self::seen( $seen, 'part:' . $id ) ) {
				return null;
			}
			$part = get_block_template( $id, 'wp_template_part' );
			return $part ? $part->content : null;
		}
		if ( 'core/pattern' === $block['blockName'] && ! empty( $attrs['slug'] ) ) {
			if ( self::seen( $seen, 'pattern:' . $attrs['slug'] ) ) {
				return null;
			}
			$pattern = WP_Block_Patterns_Registry::get_instance()->get_registered( $attrs['slug'] );
			return $pattern ? $pattern['content'] : null;
		}
		if ( 'core/block' === $block['blockName'] && ! empty( $attrs['ref'] ) ) {
			if ( self::seen( $seen, 'synced:' . (int) $attrs['ref'] ) ) {
				return null;
			}
			$synced = get_post( (int) $attrs['ref'] );
			return $synced && 'wp_block' === $synced->post_type ? $synced->post_content : null;
		}
		return null;
	}

	/** Whether the key was seen already; it is seen from now on. */
	private static function seen( array &$seen, $key ) {
		if ( isset( $seen[ $key ] ) ) {
			return true;
		}
		$seen[ $key ] = true;
		return false;
	}

	/**
	 * "block" mode in a classic theme: its templates have no place for the block, so the container goes into the
	 * product summary, after Add to cart (priority 35). A block theme has the block in its Single Product template
	 * instead; WooCommerce runs this hook there too, above Add to cart, so it is left alone. A product whose
	 * description holds the shortcode or the block has its place already: the runtime fills the first container of
	 * the page, which would be this one. Nothing until the merchant chose a placement.
	 */
	public static function summary_hook() {
		$placement = self::saved_placement();
		if ( null === $placement || 'block' !== $placement['mode'] || wp_is_block_theme() ) {
			return;
		}
		$content = (string) get_post_field( 'post_content', get_the_ID() );
		if ( has_shortcode( $content, self::SHORTCODE ) || has_block( self::BLOCK, $content ) ) {
			return;
		}
		echo self::container(); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	}
}
