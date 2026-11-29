# Duel Elemen — Bara vs Ombak

[![Bounty](https://make.fun/badge/best-two-player-fighting-game-20261129-1200.svg)](https://make.fun/bounty/best-two-player-fighting-game-20261129-1200)
[![Rank](https://make.fun/badge/best-two-player-fighting-game-20261129-1200/muherilobak-web/two-player-fighting-game/rank.svg)](https://make.fun/bounty/best-two-player-fighting-game-20261129-1200)
[![Reward](https://make.fun/badge/best-two-player-fighting-game-20261129-1200/muherilobak-web/two-player-fighting-game/reward.svg)](https://make.fun/bounty/best-two-player-fighting-game-20261129-1200)

Game duel dua pemain di satu layar: **Bara** (api, oranye-merah) melawan **Ombak** (air, biru-cyan) di panggung batu tepi pantai saat senja. Terbaik dari 3 ronde, 60 detik per ronde, dengan pukulan cepat, tendangan berdorongan, proyektil api/air, dan blok yang bisa pecah. Semua gambar digambar dengan canvas 2D dan semua suara dibuat dengan WebAudio — tanpa aset luar dan tanpa permintaan jaringan.

## Cara menjalankan

- Buka langsung `game/index.html` di desktop Chrome, atau
- Jalankan server lokal lalu buka http://localhost:8080/:
  - `node serve.ts` (Node 22), atau
  - `npx serve game` / server statis lain.

## Kontrol

| | Bara (Pemain 1) | Ombak (Pemain 2) |
|---|---|---|
| Jalan | A / D | ← / → |
| Lompat | W | ↑ |
| Blok | S | ↓ |
| Pukul (6 dmg) | F | , |
| Tendang (10 dmg) | G | . |
| Proyektil (8 dmg) | H | / |

Esc / P jeda · Enter ronde berikutnya · R ulangi pertandingan · M bisu.

## Aturan singkat

- Blok mengurangi kerusakan menjadi 1 dan menahan dorongan, tapi meter blok habis akan pecah dan membuatmu terbuka.
- Proyektil punya jeda sekitar 1,2 detik antar tembakan.
- Ronde berakhir saat satu nyawa habis atau waktu habis (nyawa lebih besar menang; seri bila sama). Menang 2 ronde berarti menang pertandingan.

## Mode tangkapan layar

- `?shot=start&seed=1` — layar versus
- `?shot=play&seed=1` — tengah pertarungan
- `?shot=end&seed=1` — momen KO
- `?shot=kick&seed=1` — tendangan mengenai lawan
