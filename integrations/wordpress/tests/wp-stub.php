<?php
/**
 * A tiny stand-in for the parts of WordPress the connector plugin uses, so the
 * plugin can be tested with plain PHP (CLI tests, and `php -S` for HTTP tests
 * against OpenSEO). State lives in a JSON file so it survives between HTTP
 * requests. This is NOT WordPress: it proves the plugin's own logic, not its
 * behaviour inside a real WordPress install.
 */

define( 'ABSPATH', __DIR__ . '/' );

$GLOBALS['scc_stub_state_file'] = getenv( 'SCC_STUB_STATE' ) ?: sys_get_temp_dir() . '/scc-stub-state.json';

function scc_stub_load() {
	$file = $GLOBALS['scc_stub_state_file'];
	$state = is_file( $file ) ? json_decode( file_get_contents( $file ), true ) : null;
	return is_array( $state ) ? $state : array(
		'options' => array( 'show_on_front' => 'page', 'page_on_front' => 1 ),
		'meta'    => array(),
		'posts'   => array(
			1 => array( 'title' => 'Home', 'path' => '' ),
			2 => array( 'title' => 'About us', 'path' => '/about' ),
		),
	);
}

function scc_stub_save( $state ) {
	file_put_contents( $GLOBALS['scc_stub_state_file'], json_encode( $state ) );
}

$GLOBALS['scc_stub'] = scc_stub_load();
register_shutdown_function( function () { scc_stub_save( $GLOBALS['scc_stub'] ); } );

const SCC_STUB_HOME = 'https://wp.example.test/';

// WordPress core ships this fallback (wp-includes/compat.php) for PHP builds
// without mbstring; the stand-in does the same.
if ( ! function_exists( 'mb_strlen' ) ) {
	function mb_strlen( $value ) { return preg_match_all( '/./us', (string) $value ); }
}

function home_url( $path = '' ) { return rtrim( SCC_STUB_HOME, '/' ) . $path; }
function get_bloginfo( $key ) { return 'Example Site'; }
function get_option( $key, $default = false ) {
	return array_key_exists( $key, $GLOBALS['scc_stub']['options'] ) ? $GLOBALS['scc_stub']['options'][ $key ] : $default;
}
function update_option( $key, $value, $autoload = null ) { $GLOBALS['scc_stub']['options'][ $key ] = $value; return true; }
function delete_option( $key ) { unset( $GLOBALS['scc_stub']['options'][ $key ] ); return true; }
function get_post_meta( $id, $key, $single ) { return $GLOBALS['scc_stub']['meta'][ $id ][ $key ] ?? ''; }
function update_post_meta( $id, $key, $value ) { $GLOBALS['scc_stub']['meta'][ $id ][ $key ] = $value; return true; }
function delete_post_meta( $id, $key ) { unset( $GLOBALS['scc_stub']['meta'][ $id ][ $key ] ); return true; }
function get_the_title( $id ) { return $GLOBALS['scc_stub']['posts'][ $id ]['title'] ?? ''; }
function url_to_postid( $url ) {
	$path = rtrim( parse_url( $url, PHP_URL_PATH ) ?? '', '/' );
	foreach ( $GLOBALS['scc_stub']['posts'] as $id => $post ) {
		if ( $post['path'] !== '' && $post['path'] === $path ) { return (int) $id; }
	}
	return 0;
}
function wp_parse_url( $url ) { return parse_url( $url ); }
function untrailingslashit( $value ) { return rtrim( $value, '/\\' ); }
function wp_generate_password( $length, $special = true, $extra = false ) { return bin2hex( random_bytes( (int) ceil( $length / 2 ) ) ); }
function wp_generate_uuid4() { return bin2hex( random_bytes( 16 ) ); }
function sanitize_text_field( $value ) { return trim( preg_replace( '/[\r\n\t ]+/', ' ', strip_tags( $value ) ) ); }
function esc_attr( $v ) { return htmlspecialchars( $v, ENT_QUOTES ); }
function esc_html( $v ) { return htmlspecialchars( $v, ENT_QUOTES ); }
function add_action( ...$args ) { $GLOBALS['scc_stub_actions'][ $args[0] ][] = $args[1]; }
function add_filter( ...$args ) {}
function add_options_page( ...$args ) {}
function register_uninstall_hook( ...$args ) {}
function is_front_page() { return false; }
function is_home() { return false; }
function is_singular() { return false; }

class WP_Error {
	public $code; public $message; public $data;
	public function __construct( $code, $message, $data = array() ) { $this->code = $code; $this->message = $message; $this->data = $data; }
}

class WP_REST_Request {
	private $params; private $headers;
	public function __construct( $params = array(), $headers = array() ) {
		$this->params = $params;
		$this->headers = array();
		foreach ( $headers as $k => $v ) { $this->headers[ strtolower( str_replace( '-', '_', $k ) ) ] = $v; }
	}
	public function get_param( $key ) { return $this->params[ $key ] ?? null; }
	public function get_header( $key ) { return $this->headers[ strtolower( str_replace( '-', '_', $key ) ) ] ?? null; }
}

$GLOBALS['scc_stub_routes'] = array();
function register_rest_route( $namespace, $route, $args ) { $GLOBALS['scc_stub_routes'][ '/' . $namespace . $route ] = $args; }

/** Dispatch like the REST server: permission check, then the callback. */
function scc_stub_dispatch( $method, $path, $params, $headers ) {
	foreach ( $GLOBALS['scc_stub_actions']['rest_api_init'] ?? array() as $init ) { $init(); }
	$GLOBALS['scc_stub_actions']['rest_api_init'] = array();
	$route = $GLOBALS['scc_stub_routes'][ $path ] ?? null;
	if ( ! $route ) { return array( 404, array( 'code' => 'rest_no_route' ) ); }
	if ( $route['methods'] !== $method ) { return array( 404, array( 'code' => 'rest_no_route' ) ); }
	$request = new WP_REST_Request( $params, $headers );
	$allowed = call_user_func( $route['permission_callback'], $request );
	if ( $allowed instanceof WP_Error ) { return array( $allowed->data['status'] ?? 403, array( 'code' => $allowed->code, 'message' => $allowed->message ) ); }
	$result = call_user_func( $route['callback'], $request );
	if ( $result instanceof WP_Error ) { return array( $result->data['status'] ?? 500, array( 'code' => $result->code, 'message' => $result->message ) ); }
	return array( 200, $result );
}

require dirname( __DIR__ ) . '/site-checkup-connector/site-checkup-connector.php';
