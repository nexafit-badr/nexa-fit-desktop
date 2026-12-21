# Shell test harness

Runs the real `main.js` against a local stand-in for the site, so the build-sync
behaviour can be proven without Windows and without touching production.

```
node test/server.js &                       # stand-in site on 127.0.0.1:8765
xvfb-run -a ./node_modules/.bin/electron test --no-sandbox
curl 'http://127.0.0.1:8765/set?v=v2'       # publish a new build stamp
curl 'http://127.0.0.1:8765/mode/set?m=type'   # simulate typing into a form
curl 'http://127.0.0.1:8765/log'            # page loads, notes shown, events
```

`test/main.js` is generated from `../main.js` with the site URL pointed at the
harness and the timers shortened. Regenerate it after any change to `main.js`.
