'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function NewHostPage() {
  const router = useRouter();
  const [label, setLabel] = useState('');
  const [ip, setIp] = useState('');
  const [sshPort, setSshPort] = useState('22');
  const [sshUser, setSshUser] = useState('root');
  const [privateKey, setPrivateKey] = useState('');
  const [log, setLog] = useState<string>('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [hostId, setHostId] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    setLog('');
    setHostId(null);
    try {
      const res = await fetch('/api/hosts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          label,
          ip,
          ssh_port: Number(sshPort),
          ssh_user: sshUser,
          private_key: privateKey,
        }),
      });
      if (!res.body) {
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error ?? 'request failed');
        setHostId(json.host_id);
        return;
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      // Accumulate the full streamed text in a ref so the host_id parse below
      // sees every chunk, not the lagging React state from the closure.
      let buffered = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = dec.decode(value, { stream: true });
        buffered += chunk;
        setLog((prev) => prev + chunk);
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const match = /\[admin\] host_id=([0-9a-f-]+)/.exec(buffered);
      if (match) setHostId(match[1]);
      // Detect [admin] ERROR: lines — stream succeeded but provisioning failed.
      const errorLine = /\[admin\] ERROR: ([^\n]+)/.exec(buffered);
      if (errorLine) throw new Error(errorLine[1]);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1>Add host</h1>
      <p className="dim small">
        The admin will SSH in as the user you provide, <code>git clone</code> the
        VMs runtime, and run <code>bootstrap.sh</code>. Progress is streamed below.
      </p>

      <form onSubmit={submit} className="card">
        <label>
          <span>Label</span>
          <input className="input" required value={label} onChange={(e) => setLabel(e.target.value)} placeholder="eu-frankfurt-01" />
        </label>
        <div className="row">
          <label style={{ flex: 2 }}>
            <span>IP address</span>
            <input className="input" required value={ip} onChange={(e) => setIp(e.target.value)} placeholder="203.0.113.4" />
          </label>
          <label style={{ width: 140 }}>
            <span>SSH port</span>
            <input className="input" type="number" required value={sshPort} onChange={(e) => setSshPort(e.target.value)} />
          </label>
          <label style={{ flex: 1 }}>
            <span>SSH user</span>
            <input className="input" required value={sshUser} onChange={(e) => setSshUser(e.target.value)} />
          </label>
        </div>
        <label>
          <span>SSH private key (PEM) — stored AES-256-GCM encrypted</span>
          <input
            type="file"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              const text = await f.text();
              setPrivateKey(text.replace(/\r\n/g, '\n').trim() + '\n');
            }}
            style={{ marginBottom: 8 }}
          />
          <textarea
            className="textarea"
            required
            rows={10}
            value={privateKey}
            onChange={(e) => setPrivateKey(e.target.value)}
            placeholder="-----BEGIN OPENSSH PRIVATE KEY-----&#10;...&#10;-----END OPENSSH PRIVATE KEY-----&#10;&#10;Or upload the key file above."
          />
          <p className="dim small" style={{ marginTop: 4 }}>
            Accepts OpenSSH (<code>BEGIN OPENSSH PRIVATE KEY</code>) or PEM
            RSA/EC (<code>BEGIN RSA PRIVATE KEY</code>). Passphrase-protected
            keys are not supported — use an unencrypted key for now.
          </p>
        </label>
        {ip && sshUser && (
          <div
            className="card"
            style={{
              background: 'var(--bg-alt, #111)',
              padding: 8,
              fontFamily: 'monospace',
              fontSize: 12,
            }}
          >
            <p className="dim small" style={{ margin: 0 }}>
              Admin will run this connection (equivalent to):
            </p>
            <code style={{ display: 'block', marginTop: 4, wordBreak: 'break-all' }}>
              ssh -p {sshPort || 22} -i &lt;your-key-file&gt; {sshUser}@{ip}
            </code>
            <p className="dim small" style={{ margin: '6px 0 0' }}>
              Or equivalently: <code>ssh -l {sshUser} {ip} -p {sshPort || 22}</code>
            </p>
          </div>
        )}
        <div className="row">
          <button className="btn" type="submit" disabled={busy}>
            {busy ? 'Provisioning…' : 'Add host and run bootstrap'}
          </button>
          <button
            className="btn secondary"
            type="button"
            disabled={busy}
            onClick={() => router.push('/hosts')}
          >
            Cancel
          </button>
        </div>
        {err && <p className="error small">{err}</p>}
      </form>

      {(log || busy) && (
        <div className="card">
          <h3>Bootstrap log</h3>
          <pre>{log || '…'}</pre>
          {hostId && (
            <p>
              Host created:{' '}
              <a href={`/hosts/${hostId}`}>{hostId}</a>
            </p>
          )}
        </div>
      )}
    </>
  );
}
