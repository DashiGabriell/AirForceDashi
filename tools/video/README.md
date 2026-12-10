# Vídeo de gameplay (protótipo)

Grava um abate numa partida só de bots, refilma com quatro câmeras e monta um
MP4 vertical (1080×1920). Precisa de FFmpeg. Saída em `tools/video/out/`.

1. `npx tsx tools/video/record.ts` — escolhe o abate (`out/clip.json`).
2. `node tools/video/server.mjs` — ponte local dos quadros (porta 8795).
3. Dev server do web e abrir `/studio.html?render`; esperar "pronto".
4. `node tools/video/encode.mjs` (`--sem-musica` para pôr a trilha na rede social).

Cortes e câmeras: `apps/web/src/dev/studio.ts` (lista `shots`).

Limites atuais: só a Arena e partidas de bots; sem tiros de canhão na imagem.
