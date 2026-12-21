'use strict';

const os = require('os');
const { spawn } = require('child_process');
const QRCode = require('qrcode');

const VIRTUAL_IFACE_PATTERN =
  /(vethernet|virtual|vmware|virtualbox|vbox|hyper-v|wsl|docker|loopback|tailscale|zerotier|hamachi|nordlynx|wireguard|bluetooth|pseudo)/i;

function getLanIps() {
  const interfaces = os.networkInterfaces();
  const candidates = [];

  for (const [name, addrs] of Object.entries(interfaces)) {
    if (!Array.isArray(addrs)) continue;
    for (const addr of addrs) {
      if (addr.family !== 'IPv4' || addr.internal) continue;
      if (addr.address.startsWith('169.254.')) continue; // link-local APIPA

      let score = 0;
      const isVirtual = VIRTUAL_IFACE_PATTERN.test(name);
      if (!isVirtual) score += 100;
      if (/wi-?fi|wlan|wireless/i.test(name)) score += 40;
      if (/ethernet|lan/i.test(name)) score += 30;
      if (addr.address.startsWith('192.168.')) score += 25;
      else if (addr.address.startsWith('10.')) score += 15;
      else if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(addr.address)) score += 5;

      candidates.push({ address: addr.address, name, score });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const ips = candidates.map((c) => c.address);
  return ips.length > 0 ? ips : ['127.0.0.1'];
}

function getPrimaryLanIp() {
  return getLanIps()[0] || '127.0.0.1';
}

async function generateQrDataUrl(text) {
  return QRCode.toDataURL(text, {
    width: 280,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
  });
}

async function generateQrSvg(text) {
  return QRCode.toString(text, {
    type: 'svg',
    width: 280,
    margin: 2,
    errorCorrectionLevel: 'M',
  });
}

function openNativeFileDialog() {
  return new Promise((resolve, reject) => {
    const psScript = [
      '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
      'Add-Type -AssemblyName System.Windows.Forms',
      '$form = New-Object System.Windows.Forms.Form',
      '$form.TopMost = $true',
      '$form.TopLevel = $true',
      '$form.WindowState = [System.Windows.Forms.FormWindowState]::Minimized',
      '$form.ShowInTaskbar = $false',
      '$dialog = New-Object System.Windows.Forms.OpenFileDialog',
      '$dialog.Title = "Chon video can nen - Video Shrink"',
      '$dialog.Filter = "Video Files (*.mp4;*.mov;*.mkv;*.avi;*.webm;*.wmv;*.m4v;*.mts;*.m2ts;*.flv;*.ts;*.3gp)|*.mp4;*.mov;*.mkv;*.avi;*.webm;*.wmv;*.m4v;*.mts;*.m2ts;*.flv;*.ts;*.3gp|All Files (*.*)|*.*"',
      '$dialog.Multiselect = $false',
      '$dialog.RestoreDirectory = $true',
      '$result = $dialog.ShowDialog($form)',
      '$form.Dispose()',
      'if ($result -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $dialog.FileName }',
    ].join('; ');

    const proc = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-STA', '-Command', psScript],
      { windowsHide: true }
    );

    let stdout = '';
    let stderr = '';

    proc.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });
    proc.on('error', (err) => {
      reject(new Error(`Không thể mở hộp thoại chọn tệp Windows: ${err.message}`));
    });
    proc.on('close', (code) => {
      if (code !== 0 && !stdout.trim()) {
        return reject(
          new Error(stderr.trim() || `Hộp thoại chọn tệp gặp lỗi (mã ${code}).`)
        );
      }
      const selected = stdout.trim();
      resolve(selected || null);
    });
  });
}

function openFolderAndSelect(filePath) {
  return new Promise((resolve, reject) => {
    const safePath = String(filePath).replace(/"/g, '');
    try {
      const proc = spawn('explorer.exe', [`/select,"${safePath}"`], {
        detached: true,
        stdio: 'ignore',
        windowsVerbatimArguments: true,
      });
      proc.on('error', (err) => reject(err));
      proc.unref();
      resolve();
    } catch (err) {
      reject(err);
    }
  });
}

function openFolder(folderPath) {
  return new Promise((resolve, reject) => {
    const safePath = String(folderPath).replace(/"/g, '');
    try {
      const proc = spawn('explorer.exe', [safePath], {
        detached: true,
        stdio: 'ignore',
      });
      proc.on('error', (err) => reject(err));
      proc.unref();
      resolve();
    } catch (err) {
      reject(err);
    }
  });
}

module.exports = {
  getLanIps,
  getPrimaryLanIp,
  generateQrDataUrl,
  generateQrSvg,
  openNativeFileDialog,
  openFolderAndSelect,
  openFolder,
};
