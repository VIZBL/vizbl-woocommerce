<?php
/**
 * Plugin Name:       Vizbl
 * Description:       Vizbl on your product pages: a button that opens the product in 3D & AR, on a wall, in a room, on a floor or on the shopper (AI try-on). Set it up once for the whole catalog.
 * Version:           0.1.0
 * Requires at least: 6.5
 * Requires PHP:      7.4
 * Requires Plugins:  woocommerce
 * Author:            Vizbl
 * License:           GPL-2.0-or-later
 * Text Domain:       vizbl
 *
 * Self-contained (spec 13.2): buttons, connections and clicks live in this site's database;
 * only the assistant's model runs in the Vizbl app (includes/class-assistant.php). The merchant API (/wp-json/vizbl-button/internal) and the Connections API (/wp-json/vizbl-button/v1)
 * follow the same contracts as Vizbl Button Cloud (tests/contract).
 */

defined( 'ABSPATH' ) || exit;

define( 'VIZBL_BUTTON_VERSION', '0.1.0' );
define( 'VIZBL_BUTTON_FILE', __FILE__ );
define( 'VIZBL_BUTTON_DIR', plugin_dir_path( __FILE__ ) );
// Brand shown in the admin (VZ-2070). The wordpress.org slug and the text domain are "vizbl" (VZ-2031); these are not.
define( 'VIZBL_BUTTON_BRAND', 'Vizbl' );
define( 'VIZBL_BUTTON_VENDOR', 'Vizbl' );
define( 'VIZBL_BUTTON_DOMAIN', 'vizbl.com' );

require_once VIZBL_BUTTON_DIR . 'includes/class-errors.php';
require_once VIZBL_BUTTON_DIR . 'includes/class-db.php';
require_once VIZBL_BUTTON_DIR . 'includes/class-template.php';
require_once VIZBL_BUTTON_DIR . 'includes/class-buttons.php';
require_once VIZBL_BUTTON_DIR . 'includes/class-catalog.php';
require_once VIZBL_BUTTON_DIR . 'includes/class-connections.php';
require_once VIZBL_BUTTON_DIR . 'includes/class-data.php';
require_once VIZBL_BUTTON_DIR . 'includes/class-pagemodel.php';
require_once VIZBL_BUTTON_DIR . 'includes/class-preset.php';
require_once VIZBL_BUTTON_DIR . 'includes/class-events.php';
require_once VIZBL_BUTTON_DIR . 'includes/class-rest.php';
require_once VIZBL_BUTTON_DIR . 'includes/class-vizbl.php';
require_once VIZBL_BUTTON_DIR . 'includes/class-store-connection.php';
require_once VIZBL_BUTTON_DIR . 'includes/class-store-catalog.php';
require_once VIZBL_BUTTON_DIR . 'includes/class-store-products.php';
require_once VIZBL_BUTTON_DIR . 'includes/class-billing.php';
require_once VIZBL_BUTTON_DIR . 'includes/class-assistant.php';
require_once VIZBL_BUTTON_DIR . 'includes/class-storefront.php';
require_once VIZBL_BUTTON_DIR . 'includes/class-admin.php';

register_activation_hook( __FILE__, array( 'Vizbl_Button_DB', 'install' ) );
register_uninstall_hook( __FILE__, array( 'Vizbl_Button_Store_Connection', 'uninstall' ) );

add_action( 'plugins_loaded', array( 'Vizbl_Button_DB', 'maybe_upgrade' ) );
add_action( 'rest_api_init', array( 'Vizbl_Button_REST', 'register' ) );
add_action( 'init', array( 'Vizbl_Button_Storefront', 'init' ) );
add_action( 'init', array( 'Vizbl_Button_Events', 'init' ) );
add_action( 'init', array( 'Vizbl_Button_Store_Catalog', 'init' ) );
add_action( 'admin_menu', array( 'Vizbl_Button_Admin', 'menu' ) );
add_action( 'admin_post_' . Vizbl_Button_Store_Connection::CALLBACK_ACTION, array( 'Vizbl_Button_Store_Connection', 'callback' ) );
