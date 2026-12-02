import { createGame, gridOf, type GameState, type PlayerId } from '@cc/engine';
import { describe, expect, it } from 'vitest';
import { drawClaimBorders, drawLandOverlay, tileCentreOnScreen, tileOutline, type Scene } from '../src/index.js';

/** A canvas stand-in that records the segments stroked and the polygons filled. */
function recorder() {
  const lines: [number, number, number, number][] = [];
  const fills: [number, number][][] = [];
  let path: [number, number][] = [];
  let at: [number, number] = [0, 0];
  const ctx = {
    save() {},
    restore() {},
    setLineDash() {},
    beginPath() {
      path = [];
    },
    moveTo(x: number, y: number) {
      at = [x, y];
      path.push(at);
    },
    lineTo(x: number, y: number) {
      lines.push([at[0], at[1], x, y]);
      at = [x, y];
      path.push(at);
    },
    closePath() {},
    stroke() {},
    fill() {
      fills.push(path);
    },
    fillRect(x: number, y: number, w: number, h: number) {
      fills.push([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]);
    },
  } as unknown as CanvasRenderingContext2D;
  return { ctx, lines, fills };
}

function sceneOf(s: GameState, x: number, y: number, overlay?: 'land'): Scene {
  return { state: s, camera: { x: x + 0.5, y: y + 0.5, zoom: 40 }, width: 800, height: 600, viewer: 'england', revealAll: true, overlay } as unknown as Scene;
}

describe('claimed land and the land overlay on every grid', () => {
  for (const scenario of ['americas', 'hex-test', 'hex-test-flat']) {
    it(`${scenario}: a lone claimed tile is outlined on its own edges and tinted in its own shape`, () => {
      const s = createGame({ scenario, seed: 3, mapSize: 'small', nations: ['england'], humans: ['england'] });
      const grid = gridOf(s);
      const [x, y] = [10, 10];
      for (const t of s.map.tiles) delete t.claim;
      s.map.tiles[y * s.map.width + x].claim = 'england' as PlayerId;
      s.map.tiles[y * s.map.width + x].t = 'plains';
      const scene = sceneOf(s, x, y, 'land');
      const c = tileCentreOnScreen(scene, x, y);

      const borders = recorder();
      drawClaimBorders(borders.ctx, scene);
      // One edge per side of the tile, every one closer to this tile's centre than to any neighbour's.
      expect(borders.lines).toHaveLength(grid.directions.length === 8 ? 4 : 6);
      const o = grid.neighbourOffsets(x, y);
      for (const [x0, y0, x1, y1] of borders.lines) {
        const mx = (x0 + x1) / 2;
        const my = (y0 + y1) / 2;
        const own = Math.hypot(mx - c.x, my - c.y);
        for (let k = 0; k < o.length; k += 2) {
          const n = tileCentreOnScreen(scene, x + o[k], y + o[k + 1]);
          expect(own).toBeLessThan(Math.hypot(mx - n.x, my - n.y));
        }
      }

      if (!s.land) {
        const overlay = recorder();
        drawLandOverlay(overlay.ctx, scene);
        const tint = overlay.fills.find((f) => f.some(([px, py]) => Math.hypot(px - c.x, py - c.y) < 40));
        expect(tint).toBeDefined();
        const outline = tileOutline(scene, x, y);
        expect(tint!.length).toBe(outline.length);
      }
    });
  }
});
