import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";

export default function MenuQrPanel() {
  const [baseOrigin, setBaseOrigin] = useState(() => window.location.origin);
  const menuUrl = `${baseOrigin.replace(/\/+$/, "")}/menu`;

  return (
    <section className="panel qr-panel">
      <h2>Customer Menu QR Code</h2>
      <p className="muted">
        One permanent QR code for the cafe. Scanning it opens the menu and the
        server starts a short-lived menu session for browsing and ordering. No
        daily reprinting is needed.
      </p>

      <label className="field qr-url-field">
        <span>Frontend Host URL</span>
        <input
          type="text"
          className="input"
          value={baseOrigin}
          onChange={(event) => setBaseOrigin(event.target.value)}
        />
      </label>

      <div className="qr-box">
        <div className="qr-frame">
          <QRCodeSVG value={menuUrl} size={220} />
        </div>
        <strong>Scan to Open Wildcats Lounge Menu</strong>
        <span className="muted">Permanent menu link</span>
      </div>

      <div className="form-actions">
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => window.print()}
        >
          Print QR Code
        </button>
        <a
          href={menuUrl}
          target="_blank"
          rel="noreferrer"
          className="btn btn-ghost"
        >
          Open Menu
        </a>
      </div>
    </section>
  );
}
