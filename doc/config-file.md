# Configuration file

gamja can be configured using a `config.json` file at the root. Example:

```json
{
	"server": {
		"url": "wss://irc.example.org",
		"autojoin": "#gamja"
	}
}
```

Errors while parsing the configuration file are logged in the
[browser's web console].

## IRC server

The `server` object configures the IRC server.

- `url` (string): WebSocket URL or path to connect to. Defaults to `/socket`.
- `autojoin` (string or array of strings): Channel(s) to automatically join
  after connecting.
- `auth` (string): set to `external` to use SASL EXTERNAL. Any other value is
  ignored: this fork has no password UI and no OAuth 2.0.
- `saslPlain` (object): `username` and `password` for SASL PLAIN. AuraSync's
  API provides them for the current session.
- `nick` (string): default nickname. If it contains a `*` character, it will be
  replaced with a random string.
- `autoconnect` (boolean): connect to the server. Without it, or without
  `saslPlain`, the client shows a screen that leads back to the site
- `ping` (number): interval in seconds to send PING commands. Set to 0 to
  disable, this is the default. Enabling PINGs can have an impact on client
  power usage and should only be enabled if necessary.

[browser's web console]: https://firefox-source-docs.mozilla.org/devtools-user/web_console/index.html
