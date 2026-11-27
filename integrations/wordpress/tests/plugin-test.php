<?php
/**
 * CLI tests for the connector plugin against the WordPress stand-in.
 * Run: php integrations/wordpress/tests/plugin-test.php
 */
putenv( 'SCC_STUB_STATE=' . sys_get_temp_dir() . '/scc-plugin-test-' . getmypid() . '.json' );
require __DIR__ . '/wp-stub.php';

$failures = 0;
function check( $name, $condition ) {
	global $failures;
	echo ( $condition ? 'PASS  ' : 'FAIL  ' ) . $name . "\n";
	if ( ! $condition ) { $failures++; }
}

$key = scc_generate_key();
$auth = array( 'X-Site-Checkup-Key' => $key );

list( $code ) = scc_stub_dispatch( 'GET', '/site-checkup/v1/status', array(), array() );
check( 'rejects a request without the key', 401 === $code );
list( $code ) = scc_stub_dispatch( 'GET', '/site-checkup/v1/status', array(), array( 'X-Site-Checkup-Key' => 'scc_wrong' ) );
check( 'rejects a wrong key', 401 === $code );
check( 'stores only a hash of the key', get_option( SCC_KEY_HASH_OPTION ) === hash( 'sha256', $key ) && get_option( SCC_KEY_HASH_OPTION ) !== $key );

list( $code, $status ) = scc_stub_dispatch( 'GET', '/site-checkup/v1/status', array(), $auth );
check( 'status works with the key', 200 === $code && 'none' === $status['seoPlugin'] );

list( $code, $page ) = scc_stub_dispatch( 'POST', '/site-checkup/v1/page', array( 'url' => 'https://www.wp.example.test/about/' ), $auth );
check( 'finds a page by its URL (www and trailing slash ignored)', 200 === $code && 2 === $page['postId'] && '' === $page['title'] );

list( $code ) = scc_stub_dispatch( 'POST', '/site-checkup/v1/page', array( 'url' => 'https://evil.example/about' ), $auth );
check( 'refuses URLs on other sites', 404 === $code );

list( $code, $home ) = scc_stub_dispatch( 'POST', '/site-checkup/v1/page', array( 'url' => 'https://wp.example.test/' ), $auth );
check( 'maps the homepage to the static front page', 200 === $code && 1 === $home['postId'] );

list( $code, $applied ) = scc_stub_dispatch( 'POST', '/site-checkup/v1/apply', array( 'url' => 'https://wp.example.test/about', 'field' => 'title', 'value' => '  About <b>Example</b> Site  ' ), $auth );
check( 'applies a title, sanitized', 200 === $code && 'About Example Site' === $applied['page']['title'] );
check( 'records the previous value', '' === $applied['change']['before'] && 'About Example Site' === $applied['change']['after'] );

list( $code ) = scc_stub_dispatch( 'POST', '/site-checkup/v1/apply', array( 'url' => 'https://wp.example.test/about', 'field' => 'post_content', 'value' => 'x' ), $auth );
check( 'refuses fields other than title and description', 400 === $code );
list( $code ) = scc_stub_dispatch( 'POST', '/site-checkup/v1/apply', array( 'url' => 'https://wp.example.test/about', 'field' => 'description', 'value' => str_repeat( 'a', 401 ) ), $auth );
check( 'refuses over-long text', 400 === $code );

list( $code, $second ) = scc_stub_dispatch( 'POST', '/site-checkup/v1/apply', array( 'url' => 'https://wp.example.test/about', 'field' => 'title', 'value' => 'About us | Example' ), $auth );
list( $code ) = scc_stub_dispatch( 'POST', '/site-checkup/v1/undo', array( 'changeId' => $applied['change']['id'] ), $auth );
check( 'will not undo a change that was overwritten since', 409 === $code );

list( $code, $undone ) = scc_stub_dispatch( 'POST', '/site-checkup/v1/undo', array( 'changeId' => $second['change']['id'] ), $auth );
check( 'undo restores the previous title', 200 === $code && 'About Example Site' === $undone['page']['title'] );
list( $code ) = scc_stub_dispatch( 'POST', '/site-checkup/v1/undo', array( 'changeId' => $second['change']['id'] ), $auth );
check( 'cannot undo twice', 409 === $code );

$GLOBALS['scc_stub']['options']['show_on_front'] = 'posts';
list( $code, $blog ) = scc_stub_dispatch( 'POST', '/site-checkup/v1/apply', array( 'url' => 'https://wp.example.test/', 'field' => 'description', 'value' => 'Welcome to the example blog.' ), $auth );
check( 'blog homepage description is stored when no SEO plugin runs', 200 === $code && 'home' === $blog['page']['kind'] && 'Welcome to the example blog.' === $blog['page']['description'] );

$newKey = scc_generate_key();
list( $code ) = scc_stub_dispatch( 'GET', '/site-checkup/v1/status', array(), $auth );
check( 'a new key replaces the old one', 401 === $code );

@unlink( $GLOBALS['scc_stub_state_file'] );
register_shutdown_function( function () { @unlink( $GLOBALS['scc_stub_state_file'] ); } );
echo $failures === 0 ? "\nAll plugin checks passed.\n" : "\n$failures check(s) failed.\n";
exit( $failures === 0 ? 0 : 1 );
