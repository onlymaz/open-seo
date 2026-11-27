<?php
/**
 * Plugin Name:       Site Check-up Connector
 * Description:       Lets your Website check-up apply the SEO title and description fixes you approve, with a history and one-click undo. Changes nothing on its own.
 * Version:           0.1.0
 * Requires at least: 6.0
 * Requires PHP:      7.4
 * License:           MIT
 * Text Domain:       site-checkup-connector
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'SCC_VERSION', '0.1.0' );
define( 'SCC_KEY_HASH_OPTION', 'scc_key_hash' );
define( 'SCC_LOG_OPTION', 'scc_change_log' );
define( 'SCC_HOME_OPTION', 'scc_home_seo' );
define( 'SCC_LOG_LIMIT', 200 );
define( 'SCC_TITLE_MAX', 200 );
define( 'SCC_DESCRIPTION_MAX', 400 );

/*
 * What this plugin can do, and nothing more:
 *   - report which SEO plugin is active,
 *   - read a page's SEO title and meta description,
 *   - set them, keeping the previous value,
 *   - undo a change it made.
 * Every request must carry the connection key. Only its SHA-256 hash is stored.
 */

// ---------------------------------------------------------------------------
// Connection key
// ---------------------------------------------------------------------------

function scc_generate_key() {
	$key = 'scc_' . wp_generate_password( 40, false, false );
	update_option( SCC_KEY_HASH_OPTION, hash( 'sha256', $key ), false );
	return $key;
}

function scc_key_is_valid( $key ) {
	$stored = get_option( SCC_KEY_HASH_OPTION );
	if ( ! is_string( $stored ) || '' === $stored || ! is_string( $key ) || '' === $key ) {
		return false;
	}
	return hash_equals( $stored, hash( 'sha256', $key ) );
}

function scc_permission( WP_REST_Request $request ) {
	if ( scc_key_is_valid( (string) $request->get_header( 'x_site_checkup_key' ) ) ) {
		return true;
	}
	return new WP_Error( 'scc_unauthorized', 'The connection key is missing or wrong.', array( 'status' => 401 ) );
}

// ---------------------------------------------------------------------------
// Where SEO values live
// ---------------------------------------------------------------------------

function scc_seo_plugin() {
	if ( defined( 'WPSEO_VERSION' ) ) {
		return 'yoast';
	}
	if ( defined( 'RANK_MATH_VERSION' ) ) {
		return 'rankmath';
	}
	return 'none';
}

function scc_meta_key( $field ) {
	$keys = array(
		'yoast'    => array( 'title' => '_yoast_wpseo_title', 'description' => '_yoast_wpseo_metadesc' ),
		'rankmath' => array( 'title' => 'rank_math_title', 'description' => 'rank_math_description' ),
		'none'     => array( 'title' => '_scc_title', 'description' => '_scc_description' ),
	);
	return $keys[ scc_seo_plugin() ][ $field ];
}

function scc_normalize_url( $url ) {
	$parts = wp_parse_url( $url );
	if ( ! $parts || empty( $parts['host'] ) ) {
		return null;
	}
	$host = strtolower( preg_replace( '/^www\./i', '', $parts['host'] ) );
	$path = isset( $parts['path'] ) ? untrailingslashit( $parts['path'] ) : '';
	return $host . $path;
}

/**
 * Resolve a URL on this site to a target: a post/page, or the blog home when
 * the front page lists posts. Returns null for URLs that aren't on this site.
 */
function scc_resolve( $url ) {
	$wanted = scc_normalize_url( $url );
	$home   = scc_normalize_url( home_url( '/' ) );
	if ( null === $wanted || null === $home ) {
		return null;
	}
	$home_host = explode( '/', $home )[0];
	if ( explode( '/', $wanted )[0] !== $home_host ) {
		return null;
	}
	if ( $wanted === $home ) {
		$front = (int) get_option( 'page_on_front' );
		if ( 'page' === get_option( 'show_on_front' ) && $front > 0 ) {
			return array( 'kind' => 'post', 'id' => $front );
		}
		return array( 'kind' => 'home', 'id' => 0 );
	}
	$id = url_to_postid( $url );
	return $id > 0 ? array( 'kind' => 'post', 'id' => $id ) : null;
}

function scc_read( $target, $field ) {
	if ( 'home' === $target['kind'] ) {
		$home = get_option( SCC_HOME_OPTION, array() );
		return isset( $home[ $field ] ) ? (string) $home[ $field ] : '';
	}
	return (string) get_post_meta( $target['id'], scc_meta_key( $field ), true );
}

function scc_write( $target, $field, $value ) {
	if ( 'home' === $target['kind'] ) {
		$home           = get_option( SCC_HOME_OPTION, array() );
		$home[ $field ] = $value;
		update_option( SCC_HOME_OPTION, $home, false );
		return;
	}
	if ( '' === $value ) {
		delete_post_meta( $target['id'], scc_meta_key( $field ) );
	} else {
		update_post_meta( $target['id'], scc_meta_key( $field ), $value );
	}
}

function scc_page_view( $url, $target ) {
	return array(
		'url'         => $url,
		'kind'        => $target['kind'],
		'postId'      => $target['id'],
		'postTitle'   => 'post' === $target['kind'] ? get_the_title( $target['id'] ) : get_bloginfo( 'name' ),
		'title'       => scc_read( $target, 'title' ),
		'description' => scc_read( $target, 'description' ),
		'editable'    => 'home' !== $target['kind'] || 'none' === scc_seo_plugin(),
	);
}

// ---------------------------------------------------------------------------
// Change log (for undo)
// ---------------------------------------------------------------------------

function scc_log_change( $entry ) {
	$log = get_option( SCC_LOG_OPTION, array() );
	array_unshift( $log, $entry );
	update_option( SCC_LOG_OPTION, array_slice( $log, 0, SCC_LOG_LIMIT ), false );
}

function scc_find_change( $change_id ) {
	foreach ( get_option( SCC_LOG_OPTION, array() ) as $index => $entry ) {
		if ( $entry['id'] === $change_id ) {
			return array( $index, $entry );
		}
	}
	return array( null, null );
}

// ---------------------------------------------------------------------------
// REST API
// ---------------------------------------------------------------------------

function scc_rest_status() {
	return array(
		'plugin'    => 'site-checkup-connector',
		'version'   => SCC_VERSION,
		'siteUrl'   => home_url( '/' ),
		'seoPlugin' => scc_seo_plugin(),
	);
}

function scc_rest_page( WP_REST_Request $request ) {
	$url    = (string) $request->get_param( 'url' );
	$target = scc_resolve( $url );
	if ( null === $target ) {
		return new WP_Error( 'scc_not_found', 'That page was not found on this WordPress site.', array( 'status' => 404 ) );
	}
	return scc_page_view( $url, $target );
}

function scc_rest_apply( WP_REST_Request $request ) {
	$url   = (string) $request->get_param( 'url' );
	$field = (string) $request->get_param( 'field' );
	$value = trim( sanitize_text_field( (string) $request->get_param( 'value' ) ) );

	if ( ! in_array( $field, array( 'title', 'description' ), true ) ) {
		return new WP_Error( 'scc_bad_field', 'Only the SEO title and description can be changed.', array( 'status' => 400 ) );
	}
	$max = 'title' === $field ? SCC_TITLE_MAX : SCC_DESCRIPTION_MAX;
	if ( '' === $value || mb_strlen( $value ) > $max ) {
		return new WP_Error( 'scc_bad_value', "The new text must be 1 to $max characters.", array( 'status' => 400 ) );
	}
	$target = scc_resolve( $url );
	if ( null === $target ) {
		return new WP_Error( 'scc_not_found', 'That page was not found on this WordPress site.', array( 'status' => 404 ) );
	}
	if ( 'home' === $target['kind'] && 'none' !== scc_seo_plugin() ) {
		return new WP_Error( 'scc_home_unsupported', 'Your SEO plugin sets the homepage title in its own settings. Change it there.', array( 'status' => 409 ) );
	}

	$before = scc_read( $target, $field );
	scc_write( $target, $field, $value );
	$entry = array(
		'id'        => wp_generate_uuid4(),
		'url'       => $url,
		'kind'      => $target['kind'],
		'postId'    => $target['id'],
		'field'     => $field,
		'before'    => $before,
		'after'     => $value,
		'appliedAt' => gmdate( 'c' ),
		'undoneAt'  => null,
	);
	scc_log_change( $entry );
	return array( 'change' => $entry, 'page' => scc_page_view( $url, $target ) );
}

function scc_rest_undo( WP_REST_Request $request ) {
	list( $index, $entry ) = scc_find_change( (string) $request->get_param( 'changeId' ) );
	if ( null === $entry ) {
		return new WP_Error( 'scc_not_found', 'That change is not in the history.', array( 'status' => 404 ) );
	}
	if ( null !== $entry['undoneAt'] ) {
		return new WP_Error( 'scc_already_undone', 'That change was already undone.', array( 'status' => 409 ) );
	}
	$target = array( 'kind' => $entry['kind'], 'id' => (int) $entry['postId'] );
	if ( scc_read( $target, $entry['field'] ) !== $entry['after'] ) {
		return new WP_Error( 'scc_changed_since', 'This text was changed again since, so it was not undone.', array( 'status' => 409 ) );
	}
	scc_write( $target, $entry['field'], $entry['before'] );
	$log                       = get_option( SCC_LOG_OPTION, array() );
	$log[ $index ]['undoneAt'] = gmdate( 'c' );
	update_option( SCC_LOG_OPTION, $log, false );
	return array( 'change' => $log[ $index ], 'page' => scc_page_view( $entry['url'], $target ) );
}

add_action(
	'rest_api_init',
	function () {
		$routes = array(
			'/status' => array( 'GET', 'scc_rest_status' ),
			'/page'   => array( 'POST', 'scc_rest_page' ),
			'/apply'  => array( 'POST', 'scc_rest_apply' ),
			'/undo'   => array( 'POST', 'scc_rest_undo' ),
		);
		foreach ( $routes as $route => $spec ) {
			register_rest_route(
				'site-checkup/v1',
				$route,
				array(
					'methods'             => $spec[0],
					'callback'            => $spec[1],
					'permission_callback' => 'scc_permission',
				)
			);
		}
	}
);

// ---------------------------------------------------------------------------
// Output when no SEO plugin is active
// ---------------------------------------------------------------------------

function scc_current_target() {
	if ( is_front_page() && is_home() ) {
		return array( 'kind' => 'home', 'id' => 0 );
	}
	if ( is_singular() ) {
		return array( 'kind' => 'post', 'id' => get_queried_object_id() );
	}
	return null;
}

add_filter(
	'pre_get_document_title',
	function ( $title ) {
		if ( 'none' !== scc_seo_plugin() ) {
			return $title;
		}
		$target = scc_current_target();
		$custom = $target ? scc_read( $target, 'title' ) : '';
		return '' !== $custom ? $custom : $title;
	},
	20
);

add_action(
	'wp_head',
	function () {
		if ( 'none' !== scc_seo_plugin() ) {
			return;
		}
		$target      = scc_current_target();
		$description = $target ? scc_read( $target, 'description' ) : '';
		if ( '' !== $description ) {
			echo '<meta name="description" content="' . esc_attr( $description ) . '" />' . "\n";
		}
	},
	1
);

// ---------------------------------------------------------------------------
// Settings page: create the key, see recent changes
// ---------------------------------------------------------------------------

add_action(
	'admin_menu',
	function () {
		add_options_page( 'Site Check-up', 'Site Check-up', 'manage_options', 'site-checkup-connector', 'scc_settings_page' );
	}
);

function scc_settings_page() {
	if ( ! current_user_can( 'manage_options' ) ) {
		return;
	}
	$new_key = null;
	if ( isset( $_POST['scc_generate'] ) && check_admin_referer( 'scc_generate_key' ) ) {
		$new_key = scc_generate_key();
	}
	$connected = (bool) get_option( SCC_KEY_HASH_OPTION );
	$log       = array_slice( get_option( SCC_LOG_OPTION, array() ), 0, 20 );
	?>
	<div class="wrap">
		<h1>Site Check-up</h1>
		<p>Connect this site to your Website check-up so it can apply the title and description fixes you approve. Nothing changes until you click <em>Apply</em> there, and every change can be undone.</p>
		<?php if ( $new_key ) : ?>
			<div class="notice notice-success"><p><strong>Your connection key (shown once):</strong></p>
			<p><input type="text" readonly class="large-text code" id="scc-key" value="<?php echo esc_attr( $new_key ); ?>" onclick="this.select()"></p>
			<p>Copy it into <em>Connect WordPress</em> on your Website check-up, together with this site's address: <code><?php echo esc_html( home_url( '/' ) ); ?></code></p></div>
		<?php endif; ?>
		<form method="post">
			<?php wp_nonce_field( 'scc_generate_key' ); ?>
			<p><button type="submit" name="scc_generate" class="button button-primary"><?php echo $connected ? 'Create a new key (the old one stops working)' : 'Create connection key'; ?></button></p>
		</form>
		<p>SEO plugin detected: <strong><?php echo esc_html( scc_seo_plugin() ); ?></strong></p>
		<h2>Recent changes</h2>
		<?php if ( empty( $log ) ) : ?>
			<p>No changes yet.</p>
		<?php else : ?>
			<table class="widefat striped"><thead><tr><th>When</th><th>Page</th><th>Field</th><th>Before</th><th>After</th><th>Undone</th></tr></thead><tbody>
			<?php foreach ( $log as $entry ) : ?>
				<tr>
					<td><?php echo esc_html( $entry['appliedAt'] ); ?></td>
					<td><?php echo esc_html( $entry['url'] ); ?></td>
					<td><?php echo esc_html( $entry['field'] ); ?></td>
					<td><?php echo esc_html( $entry['before'] ); ?></td>
					<td><?php echo esc_html( $entry['after'] ); ?></td>
					<td><?php echo esc_html( $entry['undoneAt'] ? $entry['undoneAt'] : '' ); ?></td>
				</tr>
			<?php endforeach; ?>
			</tbody></table>
		<?php endif; ?>
	</div>
	<?php
}

register_uninstall_hook( __FILE__, 'scc_uninstall' );

function scc_uninstall() {
	delete_option( SCC_KEY_HASH_OPTION );
	delete_option( SCC_LOG_OPTION );
	delete_option( SCC_HOME_OPTION );
}
