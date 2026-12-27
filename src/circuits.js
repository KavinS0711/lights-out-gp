// Circuits are polygons whose corners get rounded: [x, z, cornerRadius, elevation].
// The edge from vertex 0 to vertex 1 is always the main straight.
export const CIRCUITS = [
  {
    id: 'costa', name: 'Costa Brisa', place: 'Coastal circuit', scale: 1.25, startFrac: 0.52, pitSide: 1,
    pts: [
      [-450, 300, 60, 3], [450, 300, 45, 3], [520, 150, 50, 5], [380, 60, 35, 8],
      [470, -80, 60, 12], [400, -280, 80, 16], [150, -300, 60, 14], [60, -120, 22, 9],
      [-60, -320, 40, 13], [-330, -300, 70, 15], [-260, -60, 45, 9], [-480, 60, 70, 5],
    ],
    theme: {
      skyTop: 0x2f7fd6, skyLow: 0xcfe6f2, fog: 0xc3dcea, fogFar: 2600,
      sun: 0xfff1d6, sunPow: 3.1, sunDir: [-0.5, 0.75, 0.45], hemi: [0xbfdcff, 0x7d8a5a, 1.1],
      grass: [0x6f9444, 0x5f8439], far: 0x7f9450, gravel: 0xd8c39a, sea: true, trees: 'palm', treeCount: 23000,
      hills: 60, exposure: 0.95, clouds: { cover: 0.52, sun: 1.9, ambient: 0.5, seed: 0 },
    },
  },
  {
    id: 'arden', name: 'Ardenwood', place: 'Forest circuit', scale: 1.1, startFrac: 0.52, pitSide: 1,
    pts: [
      [-500, 350, 50, 4], [350, 350, 35, 4], [420, 200, 120, 9], [640, 60, 90, 20],
      [600, -180, 60, 26], [330, -140, 45, 20], [250, -360, 70, 24], [-50, -330, 60, 21],
      [-120, -130, 25, 14], [90, 0, 35, 11], [0, 160, 50, 8], [-330, 110, 90, 10],
      [-420, -120, 50, 15], [-640, -60, 60, 13],
    ],
    theme: {
      skyTop: 0x7d9cb8, skyLow: 0xdfe5e6, fog: 0xcdd6d8, fogFar: 1900,
      sun: 0xfff6ea, sunPow: 2.3, sunDir: [0.5, 0.65, 0.4], hemi: [0xdfe9f0, 0x5d6b48, 1.4],
      grass: [0x4f7a37, 0x436c30], far: 0x3f6231, gravel: 0xb9ab8c, sea: false, trees: 'pine', treeCount: 23000,
      hills: 90, exposure: 0.95, clouds: { cover: 0.72, sun: 1.25, ambient: 0.6, seed: 9000 },
    },
  },
  {
    id: 'noor', name: 'Al Noor', place: 'Desert night race', scale: 1.1, startFrac: 0.5, pitSide: -1,
    pts: [
      [-500, 400, 40, 3], [-500, -400, 25, 3], [-330, -300, 35, 5], [-180, -420, 45, 7],
      [300, -400, 30, 10], [200, -150, 50, 6], [420, 20, 60, 4], [350, 330, 40, 6],
      [120, 250, 28, 5], [140, -20, 35, 7], [-150, -150, 60, 9], [-250, 60, 50, 5],
      [-60, 220, 30, 3], [-150, 400, 60, 3],
    ],
    theme: {
      skyTop: 0x050914, skyLow: 0x27304a, fog: 0x1b2236, fogFar: 1900,
      sun: 0xeaf1ff, sunPow: 2.5, sunDir: [0.35, 0.9, -0.3], hemi: [0x8fa2cc, 0x5b4a36, 0.75],
      grass: [0x8a7452, 0x7f6a49], far: 0x57482f, gravel: 0xa8946c, sea: false, trees: 'palm', treeCount: 23000,
      hills: 45, night: true, exposure: 1.05, clouds: { cover: 0.46, sun: 0.07, ambient: 0.5, seed: 4000 },
    },
  },
];

export const TEAMS = [
  { name: 'Corsa Forte', body: 0xd3131b, accent: 0xffffff, css: '#e8323a', drivers: ['L. Moretti', 'D. Vance'] },
  { name: 'Halcyon', body: 0x0fb5a6, accent: 0x15191d, css: '#19c9b8', drivers: ['A. Lindqvist', 'K. Osei'] },
  { name: 'Kestrel', body: 0x14235c, accent: 0xffc21a, css: '#5b7cff', drivers: ['M. de Wit', 'S. Tanaka'] },
  { name: 'Marlow', body: 0xff7a0a, accent: 0x14181c, css: '#ff8a1f', drivers: ['O. Hartley', 'R. Castellan'] },
  { name: 'Northstar', body: 0x0c5a3c, accent: 0xd6f24a, css: '#2fae78', drivers: ['F. Almeida', 'J. Brandt'] },
];

// grip: on a dry road. wet: grip in the rain. aqua: grip lost at speed in standing water.
export const COMPOUNDS = {
  S: { name: 'Soft', grip: 1.03, wet: 0.5, aqua: 0.5, life: 0.55, color: 0xff2a2a, css: '#ff4040' },
  M: { name: 'Medium', grip: 1.0, wet: 0.48, aqua: 0.5, life: 0.85, color: 0xffd21a, css: '#ffd21a' },
  H: { name: 'Hard', grip: 0.975, wet: 0.45, aqua: 0.5, life: 1.3, color: 0xf2f2f2, css: '#f2f2f2' },
  I: { name: 'Inter', grip: 0.9, wet: 0.72, aqua: 0.24, life: 0.95, color: 0x35c04a, css: '#43cf58' },
  W: { name: 'Wet', grip: 0.84, wet: 0.675, aqua: 0.07, life: 1.3, color: 0x2f7bff, css: '#4a8dff' },
};
