#!/usr/bin/env python3
"""Transparent macOS overlay launcher for the laser3 phone laser pointer.

The WebView runs the existing host logic unchanged. Python only:
  * serves this directory on 127.0.0.1 for the WebView,
  * opens a frameless/transparent always-on-top window,
  * makes that window click-through and present on all spaces.

The phone client must be reachable at an HTTPS URL, because the Device
Orientation API requires a secure context.
"""

import argparse
import http.server
import json
import os
import socketserver
import sys
import threading
from pathlib import Path
from urllib.parse import quote, urlparse

APP_DIR = Path(__file__).resolve().parent
CONFIG_PATH = APP_DIR / "desktop-config.json"


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass


class ThreadingHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True


def load_config():
    if not CONFIG_PATH.exists():
        return {}
    try:
        data = json.loads(CONFIG_PATH.read_text())
        return data if isinstance(data, dict) else {}
    except (OSError, json.JSONDecodeError) as err:
        print("Warning: could not read {}: {}".format(CONFIG_PATH, err), file=sys.stderr)
        return {}


def parse_args(config):
    parser = argparse.ArgumentParser(
        description="Run the phone laser pointer as a transparent macOS overlay."
    )
    parser.add_argument(
        "--phone-url",
        default=os.environ.get("PHONE_URL") or config.get("phone_url"),
        help="HTTPS URL of the hosted phone.html client",
    )
    parser.add_argument(
        "--display",
        type=int,
        default=int(config.get("display", 0)),
        help="Display index for the overlay (default: 0, the main display)",
    )
    parser.add_argument(
        "--screensaver-level",
        action="store_true",
        default=bool(config.get("screensaver_level", False)),
        help="Use an even higher window level (helps over some fullscreen apps)",
    )
    args = parser.parse_args()

    if not args.phone_url:
        parser.error(
            "Phone URL is required. Pass --phone-url, set PHONE_URL, "
            "or add phone_url to desktop-config.json."
        )

    if urlparse(args.phone_url).scheme != "https":
        parser.error("Phone URL must use HTTPS (required by Device Orientation API).")

    return args


def configure_native_window(window, args):
    try:
        import AppKit
    except ImportError:
        print(
            "AppKit is unavailable; running without native overlay tweaks.",
            file=sys.stderr,
        )
        return

    native = window.native
    native.setOpaque_(False)
    native.setHasShadow_(False)
    native.setBackgroundColor_(AppKit.NSColor.clearColor())

    screensaver_level = getattr(AppKit, "NSScreenSaverWindowLevel", None)
    level = screensaver_level if args.screensaver_level and screensaver_level else AppKit.NSStatusWindowLevel
    native.setLevel_(level)

    # Let clicks pass through to whatever is underneath the overlay.
    native.setIgnoresMouseEvents_(True)

    # Appear over fullscreen spaces and stay put when spaces switch.
    behavior = (
        AppKit.NSWindowCollectionBehaviorCanJoinAllSpaces
        | AppKit.NSWindowCollectionBehaviorStationary
        | AppKit.NSWindowCollectionBehaviorIgnoresCycle
    )
    native.setCollectionBehavior_(behavior)

    screens = AppKit.NSScreen.screens()
    if screens and 0 <= args.display < len(screens):
        native.setFrame_display_(screens[args.display].frame(), True)

    # Show without stealing focus from the app underneath.
    native.orderFrontRegardless()


def main():
    config = load_config()
    args = parse_args(config)

    try:
        import webview
    except ImportError:
        print("Install pywebview first: python3 -m pip install pywebview", file=sys.stderr)
        sys.exit(1)

    handler = lambda *a, **kw: QuietHandler(*a, directory=str(APP_DIR), **kw)
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as httpd:
        port = httpd.server_address[1]
        threading.Thread(target=httpd.serve_forever, daemon=True).start()

        overlay_url = (
            "http://127.0.0.1:{}/host-overlay.html?phone={}".format(
                port, quote(args.phone_url, safe="")
            )
        )

        print("Laser overlay running on display {}.".format(args.display))
        print("Phone client: {}".format(args.phone_url))

        window = webview.create_window(
            "Phone Laser Overlay",
            overlay_url,
            width=800,
            height=600,
            frameless=True,
            transparent=True,
            resizable=False,
            focus=False,
            shadow=False,
            on_top=True,
            background_color="#000000",
        )

        window.events.before_show += lambda: configure_native_window(window, args)
        window.events.closed += httpd.shutdown

        webview.start()


if __name__ == "__main__":
    main()
