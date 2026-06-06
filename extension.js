const vscode = require('vscode');
const https = require('https');
const http = require('http');

/**
 * Fly Keep-Alive
 *
 * Pings the dev box's PUBLIC *.fly.dev URL on a timer so the request loops
 * back in through the Fly proxy and resets the autostop idle clock. Runs in
 * the LOCAL (ui) extension host — see "extensionKind": ["ui"] in package.json —
 * so the ping originates from your laptop, on the correct side of the proxy.
 *
 * While you're working it keeps the box warm; once you've been idle past
 * idleTimeoutMinutes it stops pinging and lets Fly scale the box to zero.
 */

let timer = null;
let status = null;
let lastActivity = Date.now();
let lastResult = null;

function bump() {
  lastActivity = Date.now();
}

function cfg() {
  return vscode.workspace.getConfiguration('flyKeepAlive');
}

function ping(url) {
  return new Promise((resolve) => {
    let lib;
    try {
      lib = new URL(url).protocol === 'http:' ? http : https;
    } catch (e) {
      resolve({ ok: false, error: 'invalid URL' });
      return;
    }
    const req = lib.get(url, { timeout: 10000 }, (res) => {
      res.resume(); // drain so the socket can close
      // ANY HTTP response means the proxy was reached and the box is warm,
      // including code-server's 302 redirect to its login page.
      resolve({ ok: true, status: res.statusCode });
    });
    req.on('timeout', () => {
      req.destroy();
      resolve({ ok: false, error: 'timeout' });
    });
    req.on('error', (e) => resolve({ ok: false, error: e.message }));
  });
}

function render() {
  if (!status) return;
  const c = cfg();
  if (!c.get('enabled')) {
    status.text = '$(circle-slash) Fly: off';
    status.tooltip = 'Fly Keep-Alive is disabled. Click to enable.';
    return;
  }
  const idleMin = c.get('idleTimeoutMinutes');
  const idleMs = Date.now() - lastActivity;
  if (idleMin > 0 && idleMs > idleMin * 60000) {
    status.text = '$(moon) Fly: idle';
    status.tooltip = `Idle ${Math.round(idleMs / 60000)}m — letting the box sleep. Activity resumes pinging.`;
    return;
  }
  if (lastResult && lastResult.ok) {
    status.text = '$(pulse) Fly: warm';
    status.tooltip = `Last ping OK (HTTP ${lastResult.status}). Click to ping now.`;
  } else if (lastResult) {
    status.text = '$(warning) Fly: ' + (lastResult.error || 'error');
    status.tooltip = `Last ping failed: ${lastResult.error}. Click to retry.`;
  } else {
    status.text = '$(pulse) Fly: …';
    status.tooltip = 'Fly Keep-Alive starting up.';
  }
}

async function tick() {
  const c = cfg();
  if (!c.get('enabled')) {
    render();
    return;
  }
  const idleMin = c.get('idleTimeoutMinutes');
  if (idleMin > 0 && Date.now() - lastActivity > idleMin * 60000) {
    render(); // idle — skip the ping so Fly can scale to zero
    return;
  }
  const url = c.get('url');
  if (!url) {
    lastResult = { ok: false, error: 'no URL set' };
    render();
    return;
  }
  lastResult = await ping(url);
  render();
}

function schedule() {
  if (timer) clearInterval(timer);
  const seconds = Math.max(15, cfg().get('pingIntervalSeconds') || 60);
  timer = setInterval(tick, seconds * 1000);
}

function activate(context) {
  status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  status.command = 'flyKeepAlive.pingNow';
  status.show();
  context.subscriptions.push(status);

  // Activity signals: anything that means "I'm actively working" resets the idle clock.
  context.subscriptions.push(
    vscode.window.onDidChangeWindowState((s) => { if (s.focused) bump(); }),
    vscode.workspace.onDidChangeTextDocument(bump),
    vscode.window.onDidChangeActiveTextEditor(bump),
    vscode.window.onDidChangeTextEditorSelection(bump),
    vscode.workspace.onDidSaveTextDocument(bump)
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('flyKeepAlive.pingNow', () => {
      bump();
      return tick();
    }),
    vscode.commands.registerCommand('flyKeepAlive.toggle', async () => {
      const c = cfg();
      const next = !c.get('enabled');
      await c.update('enabled', next, vscode.ConfigurationTarget.Global);
      vscode.window.showInformationMessage(`Fly Keep-Alive ${next ? 'enabled' : 'disabled'}.`);
      bump();
      tick();
    })
  );

  // Re-read interval/url immediately when settings change.
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('flyKeepAlive')) {
        schedule();
        bump();
        tick();
      }
    })
  );

  context.subscriptions.push({ dispose: () => { if (timer) clearInterval(timer); } });

  // Ping once on open, then on the interval.
  bump();
  tick();
  schedule();
}

function deactivate() {
  if (timer) clearInterval(timer);
}

module.exports = { activate, deactivate };
