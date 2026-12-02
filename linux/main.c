#define _GNU_SOURCE
#include <gtk/gtk.h>
#include <webkit2/webkit2.h>
#include <gdk/gdkkeysyms.h>
#include <gio/gio.h>
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

#ifndef APP_VERSION
#define APP_VERSION "1.0.3"
#endif

typedef struct {
    GtkWidget *window;
    WebKitWebView *web_view;
    char *web_root;
    GHashTable *local_pdfs;
    GMutex local_lock;
    guint64 next_token;
    gboolean page_ready;
    char *pending_pdf_path;
} AppState;

typedef struct {
    gchar *data;
    gsize length;
} LocalPdfEntry;

static void local_pdf_entry_free(gpointer ptr) {
    LocalPdfEntry *entry = (LocalPdfEntry *)ptr;
    if (!entry) return;
    g_free(entry->data);
    g_free(entry);
}

static const char *mime_type_for_path(const char *path) {
    const char *dot = strrchr(path, '.');
    if (!dot) return "application/octet-stream";
    if (g_ascii_strcasecmp(dot, ".html") == 0) return "text/html; charset=utf-8";
    if (g_ascii_strcasecmp(dot, ".js") == 0 || g_ascii_strcasecmp(dot, ".mjs") == 0) {
        return "application/javascript; charset=utf-8";
    }
    if (g_ascii_strcasecmp(dot, ".css") == 0) return "text/css; charset=utf-8";
    if (g_ascii_strcasecmp(dot, ".pdf") == 0) return "application/pdf";
    if (g_ascii_strcasecmp(dot, ".png") == 0) return "image/png";
    if (g_ascii_strcasecmp(dot, ".jpg") == 0 || g_ascii_strcasecmp(dot, ".jpeg") == 0) return "image/jpeg";
    if (g_ascii_strcasecmp(dot, ".svg") == 0) return "image/svg+xml";
    if (g_ascii_strcasecmp(dot, ".json") == 0) return "application/json; charset=utf-8";
    if (g_ascii_strcasecmp(dot, ".wasm") == 0) return "application/wasm";
    if (g_ascii_strcasecmp(dot, ".woff2") == 0) return "font/woff2";
    return "application/octet-stream";
}

static gboolean dir_has_index(const char *dir) {
    if (!dir) return FALSE;
    char *idx = g_build_filename(dir, "index.html", NULL);
    gboolean exists = g_file_test(idx, G_FILE_TEST_IS_REGULAR);
    g_free(idx);
    return exists;
}

static char *resolve_web_root(void) {
    const char *env_root = g_getenv("PDF_FLIP_BOOK_WEB_ROOT");
    if (dir_has_index(env_root)) {
        return g_strdup(env_root);
    }

    char exe_path[PATH_MAX];
    ssize_t len = readlink("/proc/self/exe", exe_path, sizeof(exe_path) - 1);
    if (len > 0) {
        exe_path[len] = '\0';
        char *exe_dir = g_path_get_dirname(exe_path);

        const char *candidates_rel[] = {
            "../share/pdf-flip-book/web",
            "share/pdf-flip-book/web",
            "web",
            "../../example/dist"
        };
        for (size_t i = 0; i < sizeof(candidates_rel) / sizeof(candidates_rel[0]); i++) {
            char *joined = g_build_filename(exe_dir, candidates_rel[i], NULL);
            char *canon = g_canonicalize_filename(joined, NULL);
            g_free(joined);
            if (dir_has_index(canon)) {
                g_free(exe_dir);
                return canon;
            }
            g_free(canon);
        }
        g_free(exe_dir);
    }

    const char *appdir = g_getenv("APPDIR");
    if (appdir) {
        char *appdir_web = g_build_filename(appdir, "usr", "share", "pdf-flip-book", "web", NULL);
        if (dir_has_index(appdir_web)) return appdir_web;
        g_free(appdir_web);
    }

    const char *sys_web = "/usr/share/pdf-flip-book/web";
    if (dir_has_index(sys_web)) return g_strdup(sys_web);

    return g_strdup("/usr/local/share/pdf-flip-book/web");
}

static void on_flipbook_scheme_request(WebKitURISchemeRequest *request, gpointer user_data) {
    AppState *app = (AppState *)user_data;
    const char *uri = webkit_uri_scheme_request_get_uri(request);
    GUri *parsed = g_uri_parse(uri, G_URI_FLAGS_NONE, NULL);
    if (!parsed) {
        GError *err = g_error_new_literal(G_IO_ERROR, G_IO_ERROR_INVALID_ARGUMENT, "Invalid URI");
        webkit_uri_scheme_request_finish_error(request, err);
        g_error_free(err);
        return;
    }

    const char *raw_path = g_uri_get_path(parsed);
    const char *path = (raw_path && raw_path[0]) ? raw_path : "/";

    if (g_str_has_prefix(path, "/__local__/")) {
        const char *after = path + strlen("/__local__/");
        const char *slash = strchr(after, '/');
        char *token = slash ? g_strndup(after, (gsize)(slash - after)) : g_strdup(after);

        g_mutex_lock(&app->local_lock);
        LocalPdfEntry *entry = (LocalPdfEntry *)g_hash_table_lookup(app->local_pdfs, token);
        if (entry) {
            GInputStream *stream = g_memory_input_stream_new_from_data(
                g_memdup2(entry->data, entry->length),
                (gssize)entry->length,
                g_free
            );
            gsize length = entry->length;
            g_mutex_unlock(&app->local_lock);
            g_free(token);
            g_uri_unref(parsed);
            webkit_uri_scheme_request_finish(request, stream, (gint64)length, "application/pdf");
            g_object_unref(stream);
            return;
        }
        g_mutex_unlock(&app->local_lock);
        g_free(token);
        g_uri_unref(parsed);
        GError *err = g_error_new_literal(G_IO_ERROR, G_IO_ERROR_NOT_FOUND, "Local PDF not found");
        webkit_uri_scheme_request_finish_error(request, err);
        g_error_free(err);
        return;
    }

    const char *rel = (strcmp(path, "/") == 0) ? "index.html" : (path[0] == '/' ? path + 1 : path);
    char *joined = g_build_filename(app->web_root, rel, NULL);
    char *canon_target = g_canonicalize_filename(joined, NULL);
    char *canon_root = g_canonicalize_filename(app->web_root, NULL);
    g_free(joined);
    g_uri_unref(parsed);

    const size_t root_len = strlen(canon_root);
    gboolean inside_root =
        g_str_has_prefix(canon_target, canon_root) &&
        (canon_target[root_len] == '\0' || canon_target[root_len] == G_DIR_SEPARATOR);
    g_free(canon_root);

    if (!inside_root) {
        g_free(canon_target);
        GError *err = g_error_new_literal(G_IO_ERROR, G_IO_ERROR_PERMISSION_DENIED, "Access denied");
        webkit_uri_scheme_request_finish_error(request, err);
        g_error_free(err);
        return;
    }

    gchar *contents = NULL;
    gsize length = 0;
    GError *read_err = NULL;
    if (!g_file_get_contents(canon_target, &contents, &length, &read_err)) {
        g_free(canon_target);
        webkit_uri_scheme_request_finish_error(request, read_err);
        g_error_free(read_err);
        return;
    }

    const char *mime = mime_type_for_path(canon_target);
    GInputStream *stream = g_memory_input_stream_new_from_data(contents, (gssize)length, g_free);
    webkit_uri_scheme_request_finish(request, stream, (gint64)length, mime);
    g_object_unref(stream);
    g_free(canon_target);
}

static void eval_js(AppState *app, const char *script) {
    if (!app || !app->web_view) return;
    webkit_web_view_evaluate_javascript(app->web_view, script, -1, NULL, NULL, NULL, NULL, NULL);
}

static void open_local_pdf_path(AppState *app, const char *file_path) {
    if (!file_path) return;
    if (!app->page_ready) {
        g_free(app->pending_pdf_path);
        app->pending_pdf_path = g_strdup(file_path);
        return;
    }

    gchar *contents = NULL;
    gsize length = 0;
    GError *err = NULL;
    if (!g_file_get_contents(file_path, &contents, &length, &err)) {
        g_warning("Unable to read PDF '%s': %s", file_path, err ? err->message : "unknown error");
        if (err) g_error_free(err);
        return;
    }

    g_mutex_lock(&app->local_lock);
    app->next_token++;
    char *token = g_strdup_printf("pdf-%" G_GUINT64_FORMAT, app->next_token);
    LocalPdfEntry *entry = g_new0(LocalPdfEntry, 1);
    entry->data = contents;
    entry->length = length;
    g_hash_table_replace(app->local_pdfs, token, entry);
    g_mutex_unlock(&app->local_lock);

    char *base = g_path_get_basename(file_path);
    char *escaped = g_uri_escape_string(base, "-._~", FALSE);
    char *pdf_url = g_strdup_printf("flipbook://app/__local__/%s/%s", token, escaped);
    char *js = g_strdup_printf(
        "if (window.__openDesktopPdf) { window.__openDesktopPdf('%s'); } else if (window.__openMacPdf) { window.__openMacPdf('%s'); }",
        pdf_url,
        pdf_url
    );
    eval_js(app, js);

    char *title = g_strdup_printf("%s — PDF Flip Book", base);
    gtk_window_set_title(GTK_WINDOW(app->window), title);

    g_free(title);
    g_free(js);
    g_free(pdf_url);
    g_free(escaped);
    g_free(base);
}

static void on_open_pdf_dialog(GtkWidget *widget, gpointer user_data) {
    (void)widget;
    AppState *app = (AppState *)user_data;
    GtkWidget *dialog = gtk_file_chooser_dialog_new(
        "Open PDF",
        GTK_WINDOW(app->window),
        GTK_FILE_CHOOSER_ACTION_OPEN,
        "_Cancel",
        GTK_RESPONSE_CANCEL,
        "_Open",
        GTK_RESPONSE_ACCEPT,
        NULL
    );

    GtkFileFilter *filter = gtk_file_filter_new();
    gtk_file_filter_set_name(filter, "PDF Documents (*.pdf)");
    gtk_file_filter_add_mime_type(filter, "application/pdf");
    gtk_file_filter_add_pattern(filter, "*.pdf");
    gtk_file_chooser_add_filter(GTK_FILE_CHOOSER(dialog), filter);

    if (gtk_dialog_run(GTK_DIALOG(dialog)) == GTK_RESPONSE_ACCEPT) {
        char *filename = gtk_file_chooser_get_filename(GTK_FILE_CHOOSER(dialog));
        open_local_pdf_path(app, filename);
        g_free(filename);
    }
    gtk_widget_destroy(dialog);
}

static void on_open_sample_book(GtkWidget *w, gpointer u) {
    (void)w;
    AppState *app = (AppState *)u;
    eval_js(app, "window.__macFlipbook?.load('./sample.pdf');");
    gtk_window_set_title(GTK_WINDOW(app->window), "PDF Flip Book");
}

static void on_find_pdf(GtkWidget *w, gpointer u) {
    (void)w;
    eval_js((AppState *)u, "window.__macFlipbook?.toggleSearch(true);");
}

static void on_quit_app(GtkWidget *w, gpointer u) {
    (void)w;
    AppState *app = (AppState *)u;
    gtk_window_close(GTK_WINDOW(app->window));
}

static void on_toggle_dark(GtkWidget *w, gpointer u) {
    (void)w;
    eval_js((AppState *)u, "document.getElementById('header-theme-btn')?.click();");
}

static void on_toggle_edit(GtkWidget *w, gpointer u) {
    (void)w;
    eval_js((AppState *)u, "window.__macFlipbook?.setEditMode(!window.__macFlipbook?.getState().editMode);");
}

static void on_toggle_sidebar(GtkWidget *w, gpointer u) {
    (void)w;
    eval_js((AppState *)u, "document.getElementById('toggle-config-btn')?.click();");
}

static void on_zoom_in(GtkWidget *w, gpointer u) {
    (void)w;
    eval_js((AppState *)u, "window.__macFlipbook?.zoomIn();");
}

static void on_zoom_out(GtkWidget *w, gpointer u) {
    (void)w;
    eval_js((AppState *)u, "window.__macFlipbook?.zoomOut();");
}

static void on_zoom_reset(GtkWidget *w, gpointer u) {
    (void)w;
    eval_js((AppState *)u, "window.__macFlipbook?.setZoom(1);");
}

static void on_zoom_150(GtkWidget *w, gpointer u) {
    (void)w;
    eval_js((AppState *)u, "window.__macFlipbook?.setZoom(1.5);");
}

static void on_zoom_250(GtkWidget *w, gpointer u) {
    (void)w;
    eval_js((AppState *)u, "window.__macFlipbook?.setZoom(2.5);");
}

static void on_next_page(GtkWidget *w, gpointer u) {
    (void)w;
    eval_js((AppState *)u, "window.__macFlipbook?.nextPage();");
}

static void on_prev_page(GtkWidget *w, gpointer u) {
    (void)w;
    eval_js((AppState *)u, "window.__macFlipbook?.prevPage();");
}

static void on_front_cover(GtkWidget *w, gpointer u) {
    (void)w;
    eval_js((AppState *)u, "window.__macFlipbook?.goToCover('front');");
}

static void on_back_cover(GtkWidget *w, gpointer u) {
    (void)w;
    eval_js((AppState *)u, "window.__macFlipbook?.goToCover('back');");
}

static void on_open_website(GtkWidget *w, gpointer u) {
    (void)w;
    AppState *app = (AppState *)u;
    gtk_show_uri_on_window(GTK_WINDOW(app->window), "https://ahmedfayyaz.vercel.app", GDK_CURRENT_TIME, NULL);
}

static void on_open_github(GtkWidget *w, gpointer u) {
    (void)w;
    AppState *app = (AppState *)u;
    gtk_show_uri_on_window(GTK_WINDOW(app->window), "https://github.com/Ahmedz182/PDF-Flip-Book", GDK_CURRENT_TIME, NULL);
}

static void on_about(GtkWidget *w, gpointer u) {
    (void)w;
    AppState *app = (AppState *)u;
    const char *authors[] = {"Ahmed Fayyaz <iamahmedfayyaz@gmail.com>", NULL};
    gtk_show_about_dialog(
        GTK_WINDOW(app->window),
        "program-name", "PDF Flip Book",
        "version", APP_VERSION,
        "comments", "Universal 3D/book-curl PDF reader for Linux with Dark Mode, Search, and Annotations.",
        "website", "https://github.com/Ahmedz182/PDF-Flip-Book",
        "website-label", "GitHub Repository",
        "authors", authors,
        "license-type", GTK_LICENSE_MIT_X11,
        NULL
    );
}

static GtkWidget *add_menu_item(
    GtkWidget *menu,
    GtkAccelGroup *accel,
    const char *label,
    GCallback callback,
    gpointer data,
    guint key,
    GdkModifierType mods
) {
    GtkWidget *item = gtk_menu_item_new_with_mnemonic(label);
    g_signal_connect(item, "activate", callback, data);
    if (key != 0 && accel) {
        gtk_widget_add_accelerator(item, "activate", accel, key, mods, GTK_ACCEL_VISIBLE);
    }
    gtk_menu_shell_append(GTK_MENU_SHELL(menu), item);
    return item;
}

static GtkWidget *build_menu_bar(AppState *app, GtkAccelGroup *accel) {
    GtkWidget *menubar = gtk_menu_bar_new();

    /* File */
    GtkWidget *file_root = gtk_menu_item_new_with_mnemonic("_File");
    GtkWidget *file_menu = gtk_menu_new();
    gtk_menu_item_set_submenu(GTK_MENU_ITEM(file_root), file_menu);
    add_menu_item(file_menu, accel, "_Open PDF…", G_CALLBACK(on_open_pdf_dialog), app, GDK_KEY_o, GDK_CONTROL_MASK);
    add_menu_item(file_menu, accel, "Open _Sample Book", G_CALLBACK(on_open_sample_book), app, 0, 0);
    add_menu_item(file_menu, accel, "_Find in PDF…", G_CALLBACK(on_find_pdf), app, GDK_KEY_f, GDK_CONTROL_MASK);
    gtk_menu_shell_append(GTK_MENU_SHELL(file_menu), gtk_separator_menu_item_new());
    add_menu_item(file_menu, accel, "_Quit", G_CALLBACK(on_quit_app), app, GDK_KEY_q, GDK_CONTROL_MASK);
    gtk_menu_shell_append(GTK_MENU_SHELL(menubar), file_root);

    /* View */
    GtkWidget *view_root = gtk_menu_item_new_with_mnemonic("_View");
    GtkWidget *view_menu = gtk_menu_new();
    gtk_menu_item_set_submenu(GTK_MENU_ITEM(view_root), view_menu);
    add_menu_item(view_menu, accel, "Toggle _Dark Mode", G_CALLBACK(on_toggle_dark), app, GDK_KEY_d, GDK_CONTROL_MASK);
    add_menu_item(view_menu, accel, "Toggle _Edit & Annotate", G_CALLBACK(on_toggle_edit), app, GDK_KEY_e, GDK_CONTROL_MASK);
    add_menu_item(view_menu, accel, "Toggle _Customize Sidebar", G_CALLBACK(on_toggle_sidebar), app, GDK_KEY_comma, GDK_CONTROL_MASK);
    gtk_menu_shell_append(GTK_MENU_SHELL(view_menu), gtk_separator_menu_item_new());
    add_menu_item(view_menu, accel, "Zoom _In", G_CALLBACK(on_zoom_in), app, GDK_KEY_equal, GDK_CONTROL_MASK);
    add_menu_item(view_menu, accel, "Zoom _Out", G_CALLBACK(on_zoom_out), app, GDK_KEY_minus, GDK_CONTROL_MASK);
    add_menu_item(view_menu, accel, "_Actual Size (100%)", G_CALLBACK(on_zoom_reset), app, GDK_KEY_0, GDK_CONTROL_MASK);
    add_menu_item(view_menu, accel, "Comfortable Zoom (150%)", G_CALLBACK(on_zoom_150), app, GDK_KEY_1, GDK_CONTROL_MASK);
    add_menu_item(view_menu, accel, "High Zoom (250%)", G_CALLBACK(on_zoom_250), app, GDK_KEY_2, GDK_CONTROL_MASK);
    gtk_menu_shell_append(GTK_MENU_SHELL(menubar), view_root);

    /* Go */
    GtkWidget *go_root = gtk_menu_item_new_with_mnemonic("_Go");
    GtkWidget *go_menu = gtk_menu_new();
    gtk_menu_item_set_submenu(GTK_MENU_ITEM(go_root), go_menu);
    add_menu_item(go_menu, accel, "_Next Page", G_CALLBACK(on_next_page), app, GDK_KEY_bracketright, GDK_CONTROL_MASK);
    add_menu_item(go_menu, accel, "_Previous Page", G_CALLBACK(on_prev_page), app, GDK_KEY_bracketleft, GDK_CONTROL_MASK);
    gtk_menu_shell_append(GTK_MENU_SHELL(go_menu), gtk_separator_menu_item_new());
    add_menu_item(go_menu, accel, "_Front Cover", G_CALLBACK(on_front_cover), app, 0, 0);
    add_menu_item(go_menu, accel, "_End Cover", G_CALLBACK(on_back_cover), app, 0, 0);
    gtk_menu_shell_append(GTK_MENU_SHELL(menubar), go_root);

    /* Help */
    GtkWidget *help_root = gtk_menu_item_new_with_mnemonic("_Help");
    GtkWidget *help_menu = gtk_menu_new();
    gtk_menu_item_set_submenu(GTK_MENU_ITEM(help_root), help_menu);
    add_menu_item(help_menu, accel, "Author _Website (ahmedfayyaz.vercel.app)", G_CALLBACK(on_open_website), app, 0, 0);
    add_menu_item(help_menu, accel, "_GitHub Repository", G_CALLBACK(on_open_github), app, 0, 0);
    gtk_menu_shell_append(GTK_MENU_SHELL(help_menu), gtk_separator_menu_item_new());
    add_menu_item(help_menu, accel, "_About PDF Flip Book", G_CALLBACK(on_about), app, 0, 0);
    gtk_menu_shell_append(GTK_MENU_SHELL(menubar), help_root);

    return menubar;
}

static void on_load_changed(WebKitWebView *web_view, WebKitLoadEvent event, gpointer user_data) {
    (void)web_view;
    AppState *app = (AppState *)user_data;
    if (event == WEBKIT_LOAD_FINISHED) {
        app->page_ready = TRUE;
        if (app->pending_pdf_path) {
            char *path = app->pending_pdf_path;
            app->pending_pdf_path = NULL;
            open_local_pdf_path(app, path);
            g_free(path);
        }
    }
}

static gboolean on_decide_policy(
    WebKitWebView *web_view,
    WebKitPolicyDecision *decision,
    WebKitPolicyDecisionType decision_type,
    gpointer user_data
) {
    (void)web_view;
    AppState *app = (AppState *)user_data;
    if (decision_type != WEBKIT_POLICY_DECISION_TYPE_NAVIGATION_ACTION &&
        decision_type != WEBKIT_POLICY_DECISION_TYPE_NEW_WINDOW_ACTION) {
        return FALSE;
    }

    WebKitNavigationPolicyDecision *nav_dec = WEBKIT_NAVIGATION_POLICY_DECISION(decision);
    WebKitNavigationAction *action = webkit_navigation_policy_decision_get_navigation_action(nav_dec);
    WebKitURIRequest *req = webkit_navigation_action_get_request(action);
    const char *uri = webkit_uri_request_get_uri(req);

    if (uri && !g_str_has_prefix(uri, "flipbook://") && !g_str_has_prefix(uri, "about:") &&
        !g_str_has_prefix(uri, "blob:") && !g_str_has_prefix(uri, "data:")) {
        webkit_policy_decision_ignore(decision);
        gtk_show_uri_on_window(GTK_WINDOW(app->window), uri, GDK_CURRENT_TIME, NULL);
        return TRUE;
    }
    return FALSE;
}

static void on_window_destroy(GtkWidget *widget, gpointer user_data) {
    (void)widget;
    (void)user_data;
    gtk_main_quit();
}

int main(int argc, char **argv) {
    for (int i = 1; i < argc; i++) {
        if (strcmp(argv[i], "--version") == 0 || strcmp(argv[i], "-v") == 0) {
            printf("PDF Flip Book %s\n", APP_VERSION);
            return 0;
        }
        if (strcmp(argv[i], "--help") == 0 || strcmp(argv[i], "-h") == 0) {
            printf("Usage: pdf-flip-book [FILE.pdf]\n\nNative Linux desktop PDF Flip Book viewer.\n");
            return 0;
        }
    }

    gtk_init(&argc, &argv);

    AppState app = {0};
    app.web_root = resolve_web_root();
    app.local_pdfs = g_hash_table_new_full(g_str_hash, g_str_equal, g_free, local_pdf_entry_free);
    g_mutex_init(&app.local_lock);

    for (int i = 1; i < argc; i++) {
        if (argv[i][0] != '-') {
            char *canon = g_canonicalize_filename(argv[i], NULL);
            if (g_file_test(canon, G_FILE_TEST_IS_REGULAR)) {
                app.pending_pdf_path = canon;
                break;
            }
            g_free(canon);
        }
    }

    WebKitWebContext *context = webkit_web_context_get_default();
    webkit_web_context_register_uri_scheme(context, "flipbook", on_flipbook_scheme_request, &app, NULL);
    WebKitSecurityManager *sec = webkit_web_context_get_security_manager(context);
    webkit_security_manager_register_uri_scheme_as_secure(sec, "flipbook");
    webkit_security_manager_register_uri_scheme_as_cors_enabled(sec, "flipbook");

    WebKitUserContentManager *ucm = webkit_user_content_manager_new();
    WebKitUserScript *desktop_flag = webkit_user_script_new(
        "window.__desktopApp = true;",
        WEBKIT_USER_CONTENT_INJECT_ALL_FRAMES,
        WEBKIT_USER_SCRIPT_INJECT_AT_DOCUMENT_START,
        NULL,
        NULL
    );
    webkit_user_content_manager_add_script(ucm, desktop_flag);
    webkit_user_script_unref(desktop_flag);

    app.window = gtk_window_new(GTK_WINDOW_TOPLEVEL);
    gtk_window_set_title(GTK_WINDOW(app.window), "PDF Flip Book");
    gtk_window_set_default_size(GTK_WINDOW(app.window), 1380, 900);
    gtk_widget_set_size_request(app.window, 860, 600);
    gtk_window_set_position(GTK_WINDOW(app.window), GTK_WIN_POS_CENTER);
    gtk_window_set_icon_name(GTK_WINDOW(app.window), "pdf-flip-book");
    g_signal_connect(app.window, "destroy", G_CALLBACK(on_window_destroy), &app);

    GtkAccelGroup *accel = gtk_accel_group_new();
    gtk_window_add_accel_group(GTK_WINDOW(app.window), accel);

    GtkWidget *vbox = gtk_box_new(GTK_ORIENTATION_VERTICAL, 0);
    gtk_container_add(GTK_CONTAINER(app.window), vbox);

    GtkWidget *menubar = build_menu_bar(&app, accel);
    gtk_box_pack_start(GTK_BOX(vbox), menubar, FALSE, FALSE, 0);

    app.web_view = WEBKIT_WEB_VIEW(webkit_web_view_new_with_user_content_manager(ucm));
    WebKitSettings *settings = webkit_web_view_get_settings(app.web_view);
    webkit_settings_set_enable_javascript(settings, TRUE);
    webkit_settings_set_enable_webgl(settings, TRUE);

    g_signal_connect(app.web_view, "load-changed", G_CALLBACK(on_load_changed), &app);
    g_signal_connect(app.web_view, "decide-policy", G_CALLBACK(on_decide_policy), &app);

    gtk_box_pack_start(GTK_BOX(vbox), GTK_WIDGET(app.web_view), TRUE, TRUE, 0);
    gtk_widget_show_all(app.window);

    webkit_web_view_load_uri(app.web_view, "flipbook://app/index.html");

    gtk_main();

    g_object_unref(ucm);
    g_free(app.pending_pdf_path);
    g_free(app.web_root);
    g_hash_table_destroy(app.local_pdfs);
    g_mutex_clear(&app.local_lock);
    return 0;
}
