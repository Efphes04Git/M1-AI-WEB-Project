/**
 * Couche d'effets visuels 2D légers pour chaque commande gestuelle audio :
 * - Sélection [left, right] (rideau cyan) & Désélection (snap lumineux)
 * - Volume +/- dB (mini VU-mètre LED vertical + halo)
 * - Fade In (rampe dorée ->) & Fade Out (rampe violette <-)
 * - Scrubbing (tête de lecture verticale + chevrons >>> / <<<)
 * - Play / Pause (onde circulaire + icône ▶ / ⏸)
 * - Undo (flash rembobinage <-) & Redo (flash avance ->)
 * - Revert All (anneau de maintien 1s + vague de nettoyage)
 *
 * Dessine en coordonnées visuelles non-inversées (compense le scaleX(-1) du canvas).
 */

interface TransientEffect {
  type: 'fade-in' | 'fade-out' | 'play' | 'pause' | 'undo' | 'redo' | 'selection-clear' | 'revert-wipe';
  startTime: number;
  durationMs: number;
  x?: number; // [0..1] en coordonnées visuelles
}

export class GestureEffectsOverlay {
  private transients: TransientEffect[] = [];

  // État sélection temps réel
  private selection: { left: number; right: number; isJoined: boolean } | null = null;

  // État VU-mètre volume
  private volumeLevel = 0.65;
  private volumeLastUpdate = -1;
  private volumeDeltaSign = 0;

  // État scrubbing
  private scrubState: {
    direction: 'GAUCHE' | 'DROITE';
    x: number;
    lastUpdate: number;
  } | null = null;

  // État Play/Pause (bascule visuelle pour la démo)
  private isPlaying = false;

  // État maintien Revert All (0..1)
  private revertProgress = 0;

  public setSelection(left: number, right: number, isJoined: boolean): void {
    this.selection = { left, right, isJoined };
  }

  public clearActiveSelection(): void {
    this.selection = null;
  }

  public triggerSelectionClear(centerX: number, timestamp: number): void {
    this.selection = null;
    this.transients.push({
      type: 'selection-clear',
      startTime: timestamp,
      durationMs: 220,
      x: centerX,
    });
  }

  public triggerVolume(deltaDb: number, timestamp: number): void {
    this.volumeLevel = Math.max(0, Math.min(1, this.volumeLevel + deltaDb / 24));
    this.volumeLastUpdate = timestamp;
    this.volumeDeltaSign = deltaDb >= 0 ? 1 : -1;
  }

  public triggerFadeIn(timestamp: number): void {
    this.pushCoalesced('fade-in', timestamp, 340);
  }

  public triggerFadeOut(timestamp: number): void {
    this.pushCoalesced('fade-out', timestamp, 340);
  }

  public triggerScrub(direction: 'GAUCHE' | 'DROITE', visualX: number, timestamp: number): void {
    this.scrubState = {
      direction,
      x: Math.max(0.05, Math.min(0.95, visualX)),
      lastUpdate: timestamp,
    };
  }

  public triggerPlayPause(timestamp: number): void {
    this.isPlaying = !this.isPlaying;
    this.transients.push({
      type: this.isPlaying ? 'play' : 'pause',
      startTime: timestamp,
      durationMs: 380,
    });
  }

  public triggerUndo(timestamp: number): void {
    this.transients.push({
      type: 'undo',
      startTime: timestamp,
      durationMs: 300,
    });
  }

  public triggerRedo(timestamp: number): void {
    this.transients.push({
      type: 'redo',
      startTime: timestamp,
      durationMs: 300,
    });
  }

  public setRevertProgress(progress: number): void {
    this.revertProgress = Math.max(0, Math.min(1, progress));
  }

  public triggerRevertConfirm(timestamp: number): void {
    this.revertProgress = 0;
    this.selection = null;
    this.volumeLevel = 0.65;
    this.transients.push({
      type: 'revert-wipe',
      startTime: timestamp,
      durationMs: 420,
    });
  }

  /**
   * Dessine tous les effets actifs sur le contexte 2D (en compensant le miroir CSS scaleX(-1)).
   */
  public render(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    timestamp: number
  ): void {
    if (width <= 0 || height <= 0) return;

    ctx.save();
    // Compenser le transform: scaleX(-1) du canvas pour que texte, icônes et directions soient à l'endroit
    ctx.translate(width, 0);
    ctx.scale(-1, 1);

    // 1. Rideau de sélection actif
    if (this.selection) {
      this.drawSelectionCurtain(ctx, width, height, this.selection);
    }

    // 2. Mini VU-mètre Volume (fondu doux sur 500 ms après le dernier mouvement)
    if (this.volumeLastUpdate > 0) {
      const age = timestamp - this.volumeLastUpdate;
      if (age < 550) {
        const alpha = age < 300 ? 1 : 1 - (age - 300) / 250;
        this.drawVolumeMeter(ctx, width, height, alpha);
      } else {
        this.volumeLastUpdate = -1;
      }
    }

    // 3. Scrubbing (tête de lecture + chevrons directionnels)
    if (this.scrubState) {
      const age = timestamp - this.scrubState.lastUpdate;
      if (age < 260) {
        const alpha = 1 - age / 260;
        this.drawScrubOverlay(ctx, width, height, this.scrubState, alpha, timestamp);
      } else {
        this.scrubState = null;
      }
    }

    // 4. Anneau de maintien Revert All (0 < progress < 1)
    if (this.revertProgress > 0 && this.revertProgress < 1) {
      this.drawRevertHoldRing(ctx, width, height, this.revertProgress);
    }

    // 5. Effets transitoires (Fade In/Out, Play/Pause, Undo/Redo, Snap désélection, Wipe Revert)
    const activeTransients: TransientEffect[] = [];
    for (const fx of this.transients) {
      const t = (timestamp - fx.startTime) / fx.durationMs;
      if (t >= 0 && t < 1) {
        this.drawTransient(ctx, width, height, fx, t);
        activeTransients.push(fx);
      }
    }
    this.transients = activeTransients;

    ctx.restore();
  }

  private pushCoalesced(type: 'fade-in' | 'fade-out', timestamp: number, durationMs: number): void {
    const existing = this.transients.find((fx) => fx.type === type);
    if (existing) {
      existing.startTime = timestamp;
      existing.durationMs = durationMs;
    } else {
      this.transients.push({ type, startTime: timestamp, durationMs });
    }
  }

  private drawSelectionCurtain(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    sel: { left: number; right: number; isJoined: boolean }
  ): void {
    const x1 = sel.left * width;
    const x2 = sel.right * width;
    const w = Math.max(2, x2 - x1);
    const color = sel.isJoined ? '#d2a8ff' : '#00e5ff';

    ctx.save();
    ctx.fillStyle = sel.isJoined ? 'rgba(210, 168, 255, 0.22)' : 'rgba(0, 229, 255, 0.14)';
    ctx.fillRect(x1, 0, w, height);

    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.shadowColor = color;
    ctx.shadowBlur = 12;

    // Bornes verticales gauche & droite
    ctx.beginPath();
    ctx.moveTo(x1, 14);
    ctx.lineTo(x1, height - 14);
    ctx.moveTo(x2, 14);
    ctx.lineTo(x2, height - 14);
    ctx.stroke();

    // Petits crochets [ et ] en haut
    ctx.beginPath();
    ctx.moveTo(x1 + 10, 14);
    ctx.lineTo(x1, 14);
    ctx.moveTo(x2 - 10, 14);
    ctx.lineTo(x2, 14);
    ctx.stroke();
    ctx.restore();
  }

  private drawVolumeMeter(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    alpha: number
  ): void {
    const segments = 10;
    const meterW = 14;
    const meterH = Math.min(200, height * 0.45);
    const x = width - 34;
    const y = (height - meterH) / 2;
    const gap = 4;
    const segH = (meterH - gap * (segments - 1)) / segments;

    ctx.save();
    ctx.globalAlpha = alpha;

    // Fond translucide
    ctx.fillStyle = 'rgba(13, 17, 23, 0.72)';
    ctx.beginPath();
    ctx.roundRect(x - 6, y - 10, meterW + 12, meterH + 20, 8);
    ctx.fill();

    // Barres LED (vert -> ambre -> rouge)
    const litCount = Math.round(this.volumeLevel * segments);
    for (let i = 0; i < segments; i++) {
      const segY = y + meterH - (i + 1) * segH - i * gap;
      const isLit = i < litCount;
      const ledColor = i >= 8 ? '#ff4d4f' : i >= 5 ? '#f5b82e' : '#3fb950';
      ctx.fillStyle = isLit ? ledColor : 'rgba(255, 255, 255, 0.12)';
      if (isLit) {
        ctx.shadowColor = ledColor;
        ctx.shadowBlur = 6;
      } else {
        ctx.shadowBlur = 0;
      }
      ctx.fillRect(x, segY, meterW, segH);
    }

    // Légère lueur directionnelle en haut (+dB) ou bas (-dB)
    ctx.shadowBlur = 0;
    const pulseGrad = ctx.createLinearGradient(0, 0, 0, height);
    if (this.volumeDeltaSign > 0) {
      pulseGrad.addColorStop(0, `rgba(63, 185, 80, ${0.18 * alpha})`);
      pulseGrad.addColorStop(0.25, 'rgba(63, 185, 80, 0)');
    } else {
      pulseGrad.addColorStop(0.75, 'rgba(88, 166, 255, 0)');
      pulseGrad.addColorStop(1, `rgba(88, 166, 255, ${0.18 * alpha})`);
    }
    ctx.fillStyle = pulseGrad;
    ctx.fillRect(0, 0, width, height);

    ctx.restore();
  }

  private drawScrubOverlay(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    scrub: { direction: 'GAUCHE' | 'DROITE'; x: number },
    alpha: number,
    timestamp: number
  ): void {
    const px = scrub.x * width;
    const isRight = scrub.direction === 'DROITE';
    const dirSign = isRight ? 1 : -1;

    ctx.save();
    ctx.globalAlpha = alpha;

    // Ligne verticale "tête de lecture"
    ctx.strokeStyle = '#58a6ff';
    ctx.lineWidth = 2.5;
    ctx.shadowColor = '#58a6ff';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.moveTo(px, 24);
    ctx.lineTo(px, height - 24);
    ctx.stroke();

    // 3 chevrons animés >>> ou <<<
    const cy = height * 0.5;
    const phase = ((timestamp / 180) % 1) * 14 * dirSign;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 0; i < 3; i++) {
      const cx = px + dirSign * (24 + i * 16) + phase;
      const chevAlpha = Math.max(0.2, 1 - i * 0.25);
      ctx.strokeStyle = `rgba(88, 166, 255, ${chevAlpha})`;
      ctx.beginPath();
      ctx.moveTo(cx - dirSign * 7, cy - 12);
      ctx.lineTo(cx + dirSign * 5, cy);
      ctx.lineTo(cx - dirSign * 7, cy + 12);
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawRevertHoldRing(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    progress: number
  ): void {
    const cx = width / 2;
    const cy = height / 2;
    const radius = Math.min(width, height) * 0.14;

    ctx.save();
    // Légère tension sombre en bordure
    const vig = ctx.createRadialGradient(cx, cy, radius * 1.4, cx, cy, Math.max(width, height) * 0.65);
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vig.addColorStop(1, `rgba(180, 20, 20, ${0.35 * progress})`);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, width, height);

    // Piste de l'anneau
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
    ctx.lineWidth = 7;
    ctx.stroke();

    // Progression rouge/orange
    ctx.beginPath();
    ctx.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
    ctx.strokeStyle = '#ff4d4f';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.shadowColor = '#ff4d4f';
    ctx.shadowBlur = 14;
    ctx.stroke();

    // Texte % au centre
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 18px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`REVERT ${Math.round(progress * 100)}%`, cx, cy);
    ctx.restore();
  }

  private drawTransient(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    fx: TransientEffect,
    t: number
  ): void {
    const easeOut = 1 - (1 - t) * (1 - t);
    const fadeOut = 1 - t;

    ctx.save();

    if (fx.type === 'fade-in') {
      // Rampe dorée douce balayant de gauche à droite
      const sweepX = easeOut * width;
      const grad = ctx.createLinearGradient(0, 0, Math.max(1, sweepX), 0);
      grad.addColorStop(0, 'rgba(255, 200, 60, 0)');
      grad.addColorStop(0.7, `rgba(255, 200, 60, ${0.22 * fadeOut})`);
      grad.addColorStop(1, `rgba(255, 230, 120, ${0.42 * fadeOut})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, sweepX, height);

      // Courbe visuelle ascendante "/"
      ctx.strokeStyle = `rgba(255, 215, 80, ${0.85 * fadeOut})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(24, height - 36);
      ctx.lineTo(Math.max(24, sweepX - 24), 36);
      ctx.stroke();
    } else if (fx.type === 'fade-out') {
      // Rampe violette balayant de droite à gauche
      const sweepX = width * (1 - easeOut);
      const grad = ctx.createLinearGradient(width, 0, Math.min(width - 1, sweepX), 0);
      grad.addColorStop(0, 'rgba(163, 113, 247, 0)');
      grad.addColorStop(0.7, `rgba(163, 113, 247, ${0.24 * fadeOut})`);
      grad.addColorStop(1, `rgba(210, 168, 255, ${0.45 * fadeOut})`);
      ctx.fillStyle = grad;
      ctx.fillRect(sweepX, 0, width - sweepX, height);

      // Courbe visuelle descendante "\"
      ctx.strokeStyle = `rgba(210, 168, 255, ${0.85 * fadeOut})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(Math.min(width - 24, sweepX + 24), 36);
      ctx.lineTo(width - 24, height - 36);
      ctx.stroke();
    } else if (fx.type === 'play' || fx.type === 'pause') {
      const cx = width / 2;
      const cy = height / 2;
      const color = fx.type === 'play' ? '#3fb950' : '#f5b82e';

      // Onde circulaire (ripple)
      ctx.beginPath();
      ctx.arc(cx, cy, 24 + easeOut * 75, 0, Math.PI * 2);
      ctx.strokeStyle = color;
      ctx.globalAlpha = fadeOut * 0.75;
      ctx.lineWidth = 3;
      ctx.stroke();

      // Icône ▶ ou ⏸ au centre
      const scale = 0.85 + easeOut * 0.35;
      ctx.translate(cx, cy);
      ctx.scale(scale, scale);
      ctx.fillStyle = color;
      ctx.globalAlpha = fadeOut * 0.9;
      if (fx.type === 'play') {
        ctx.beginPath();
        ctx.moveTo(-12, -18);
        ctx.lineTo(20, 0);
        ctx.lineTo(-12, 18);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillRect(-14, -18, 10, 36);
        ctx.fillRect(4, -18, 10, 36);
      }
    } else if (fx.type === 'undo' || fx.type === 'redo') {
      const isUndo = fx.type === 'undo';
      const colorRgb = isUndo ? '88, 166, 255' : '63, 185, 80';
      const grad = ctx.createLinearGradient(isUndo ? width : 0, 0, isUndo ? 0 : width, 0);
      grad.addColorStop(0, `rgba(${colorRgb}, 0)`);
      grad.addColorStop(1, `rgba(${colorRgb}, ${0.32 * fadeOut})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      // Symbole ↩ ou ↪ qui glisse dans sa direction
      const offset = (isUndo ? -1 : 1) * easeOut * 55;
      ctx.fillStyle = `rgba(${colorRgb}, ${0.95 * fadeOut})`;
      ctx.font = 'bold 46px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(isUndo ? '↩' : '↪', width / 2 + offset, height / 2);
    } else if (fx.type === 'selection-clear') {
      // Snap lumineux qui se contracte au point de jonction
      const cx = (fx.x ?? 0.5) * width;
      const cy = height / 2;
      const r = Math.max(2, (1 - easeOut) * 48);
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(210, 168, 255, ${fadeOut})`;
      ctx.lineWidth = 4;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(cx, 20);
      ctx.lineTo(cx, height - 20);
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.8 * fadeOut})`;
      ctx.lineWidth = 2;
      ctx.stroke();
    } else if (fx.type === 'revert-wipe') {
      // Vague de nettoyage verticale haut -> bas
      const wipeY = easeOut * height;
      const grad = ctx.createLinearGradient(0, Math.max(0, wipeY - 90), 0, wipeY + 10);
      grad.addColorStop(0, 'rgba(255, 77, 79, 0)');
      grad.addColorStop(0.75, `rgba(255, 77, 79, ${0.35 * fadeOut})`);
      grad.addColorStop(1, `rgba(255, 255, 255, ${0.75 * fadeOut})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, Math.max(0, wipeY - 90), width, 100);
    }

    ctx.restore();
  }
}
