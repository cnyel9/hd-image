export const config = { maxDuration: 60 };

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.status(405).setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify({ error: 'Metode tidak didukung' }));
  }
  // Ambil token + task + server iLoveIMG dari halaman publik mereka.
  // File gambar TIDAK lewat sini, browser kirim langsung ke server iLoveIMG.
  try {
    const pageRes = await fetch('https://www.iloveimg.com/upscale-image', {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36', 'Accept': 'text/html' },
      signal: AbortSignal.timeout(25000)
    });
    if (!pageRes.ok) throw new Error('HTTP ' + pageRes.status);
    const html = await pageRes.text();
    const configMatch = html.match(/var ilovepdfConfig = ({.*?});/s);
    const taskMatch = html.match(/ilovepdfConfig\.taskId\s*=\s*['"]([a-zA-Z0-9]+)['"]/);
    if (!configMatch || !taskMatch) throw new Error('Konfigurasi pemroses tidak ditemukan');
    const config = JSON.parse(configMatch[1]);
    const servers = config.servers || [];
    if (!config.token || servers.length === 0) throw new Error('Server pemroses tidak tersedia');
    const chosenServer = servers[Math.floor(Math.random() * servers.length)];
    const base = chosenServer.includes('.com') ? `https://${chosenServer}` : `https://${chosenServer}.${config.site || 'iloveimg'}.com`;
    res.status(200).setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res.end(JSON.stringify({
      ok: true,
      token: config.token,
      taskId: taskMatch[1],
      server: base,
      tool: config.tool,
      subtool: config.subtool || null,
      defaultOptions: config.defaultOptions || {}
    }));
  } catch (e) {
    res.status(502).setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify({ error: 'Gagal menyiapkan sesi pemroses: ' + (e.message || String(e)).slice(0, 150) }));
  }
}
