import { Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HeidiDimensionKey, HeidiRttDimensionAssessment } from '../models/heidi.models';
import { EnRoundTripRecord, RttRecord } from '../services/heidi-rtt.service';
import { HeidiHl, HeidiReaderTextComponent } from './heidi-reader-text.component';

export interface BertScoreRecord { f1_x100: number; model: string; chunked: boolean }

/** Neutral status labels — no "Agreement" verdict from an uncalibrated threshold. */
export function rttStatusLabel(r: RttRecord | null | undefined): string {
  if (!r) { return 'Not evaluated'; }
  switch (r.status) {
    case 'disagreement': return 'Potential disagreement';
    case 'agreement': return 'Evaluated';
    case 'expert_reviewed': return 'Expert reviewed';
    case 'running': return 'Running';
    case 'failed': return 'Failed';
    default: return 'Not evaluated';
  }
}

/**
 * Compact, collapsed-by-default Round-Trip Translation section with
 * phrase-level colour-coded highlighting across all 8 dimensions.
 *
 * Workflow "de": Two equal-width columns:
 *   Left : Human English Translation — Elisabeth P. Stork (1915)
 *   Right: AI-generated English — translated from Johanna Spyri's German original
 *
 * Workflow "en": Stork's English → AI German → AI English (Workflow B stability check).
 */
@Component({
  selector: 'app-heidi-rtt-section',
  standalone: true,
  imports: [CommonModule, HeidiReaderTextComponent],
  template: `
  <section class="hrs" data-test="rtt-section">
    <button type="button" class="hrs-head" (click)="expanded = !expanded" [attr.aria-expanded]="expanded" data-test="rtt-toggle">
      <span class="hrs-title">Round-Trip Translation</span>
      <span class="hrs-score" *ngIf="headScore !== null" data-test="rtt-head-score">
        {{ headScore }}<small>/100</small></span>
      <span class="hrs-status" [attr.data-status]="statusA" data-test="rtt-status">{{ statusA }}</span>
      <span class="hrs-chev" aria-hidden="true">{{ expanded ? '▾' : '▸' }}</span>
    </button>

    <div class="hrs-body" *ngIf="expanded" data-test="rtt-body">
      <div class="hrs-switch" role="tablist" aria-label="Round-trip workflow">
        <button type="button" role="tab" [attr.aria-selected]="mode === 'de'" [class.on]="mode === 'de'" (click)="mode = 'de'" data-test="rtt-mode-de">German original → AI English</button>
        <button type="button" role="tab" [attr.aria-selected]="mode === 'en'" [class.on]="mode === 'en'" (click)="mode = 'en'" data-test="rtt-mode-en">Stork's English → AI German → AI English</button>
      </div>

      <ng-container *ngIf="mode === 'de'">
        <!-- Dimension selector -->
        <div class="hrs-dim-bar" role="tablist" aria-label="RTT Dimensions">
          <button *ngFor="let d of dims" type="button" class="hrs-dim-tab"
                  [class.hrs-dim-tab--active]="selectedDimension === d.key"
                  (click)="selectDim(d.key)" [attr.aria-selected]="selectedDimension === d.key">
            <span class="hrs-dim-name">{{ d.label }}</span>
            <span class="hrs-dim-badge" *ngIf="getDimScore(d.key) as sc">{{ sc }}</span>
            <span class="hrs-dim-na" *ngIf="getDimScore(d.key) === null && rttDimensions[d.key]?.status === 'not_applicable'">N/A</span>
          </button>
        </div>

        <!-- Metrics comparison strip -->
        <div class="hrs-metrics">
          <span>Direct literary score <strong>{{ directScoreDisplay }}</strong></span>
          <span>RTT comparison score <strong data-test="rtt-sim">{{ rttScoreDisplay }}</strong></span>
          <span *ngIf="currentDiff !== null" title="Absolute difference between direct and RTT score">Difference <strong>{{ currentDiff }} pts</strong></span>
          <span *ngIf="bert">BERTScore F1 <strong data-test="rtt-bert">{{ bert.f1_x100 }}</strong></span>
        </div>

        <!-- Highlighting legend -->
        <div class="hrs-legend" aria-label="Highlighting Legend">
          <span class="hrs-legend-item"><span class="hrs-swatch p-preserved"></span> Preserved</span>
          <span class="hrs-legend-item"><span class="hrs-swatch p-changed"></span> Changed</span>
          <span class="hrs-legend-item"><span class="hrs-swatch p-lost"></span> Lost in AI</span>
          <span class="hrs-legend-item"><span class="hrs-swatch p-added"></span> Added in AI</span>
          <span class="hrs-legend-item"><span class="hrs-swatch p-uncertain"></span> Uncertain</span>
        </div>

        <!-- Two equal-width English text comparison columns -->
        <div class="hrs-cols hrs-cols--two">
          <div class="hrs-col">
            <div class="hrs-col-head">
              <span class="hrs-lbl">Human English Translation — Elisabeth P. Stork</span>
            </div>
            <div class="hrs-read" lang="en">
              <app-heidi-reader-text
                lang="en"
                [text]="english || ''"
                [phrases]="rttPhrasesHuman"
                [activeIds]="activeIds"
                (pickSegment)="onPick($event)">
              </app-heidi-reader-text>
            </div>
          </div>

          <div class="hrs-col">
            <div class="hrs-col-head">
              <span class="hrs-lbl">AI-generated English — from Johanna Spyri's Original</span>
            </div>
            <div class="hrs-read" lang="en" data-test="rtt-ai-en">
              <app-heidi-reader-text
                *ngIf="aiEnglish; else noBt"
                lang="en"
                [text]="aiEnglish"
                [phrases]="rttPhrasesAi"
                [activeIds]="activeIds"
                (pickSegment)="onPick($event)">
              </app-heidi-reader-text>
              <ng-template #noBt><p class="hrs-muted">Not generated yet.</p></ng-template>
            </div>
          </div>
        </div>

        <p class="hrs-note">Evaluated with Context-Aware Hierarchical Literary Translation Evaluation (CH-LTE). Clicking any highlighted phrase reveals its classification and literary rationale in the Evidence Inspector.</p>
        <p class="hrs-err" *ngIf="errorA">{{ errorA }}</p>

        <div class="hrs-actions">
          <button type="button" class="hrs-btn" (click)="generateA.emit()" [disabled]="busyA || !german || !english" data-test="rtt-generate">
            {{ busyA ? 'Generating…' : (aiEnglish ? 'Regenerate' : 'Generate') }}
          </button>
        </div>

        <!-- Collapsed research & technical provenance details -->
        <details class="hrs-research" data-test="rtt-research">
          <summary>Research & Model Details</summary>
          <div class="hrs-research-content">
            <dl class="hrs-dl">
              <dt>Evaluation Method</dt>
              <dd>CH-LTE Contextual Literary Evaluation (v1 rubric)</dd>
              <dt>Translation Engine</dt>
              <dd>{{ recA?.translation_model || 'Neural Machine Translation (de → en)' }}</dd>
              <dt>Lexical Similarity</dt>
              <dd>{{ recA?.rtt_semantic_score !== null && recA?.rtt_semantic_score !== undefined ? recA!.rtt_semantic_score + '/100' : '—' }} (heidi-english-lexical-sim-v1)</dd>
              <dt>Spyri's German Text</dt>
              <dd lang="de">{{ german || '—' }}</dd>
            </dl>
          </div>
        </details>
      </ng-container>

      <ng-container *ngIf="mode === 'en'">
        <div class="hrs-cols">
          <div><span class="hrs-lbl">Human English (Stork)</span><p lang="en">{{ english || '—' }}</p></div>
          <div><span class="hrs-lbl">AI German (machine translation of Stork — not Spyri's original)</span>
            <p lang="de" *ngIf="recB?.ai_german as g; else noG" data-test="rtt-b-de">{{ g }}</p><ng-template #noG><p class="hrs-muted">Not generated yet.</p></ng-template></div>
          <div><span class="hrs-lbl">AI English (back from the AI German)</span>
            <p lang="en" *ngIf="recB?.ai_back_english as e; else noE" data-test="rtt-b-en">{{ e }}</p><ng-template #noE><p class="hrs-muted">Not generated yet.</p></ng-template></div>
        </div>
        <div class="hrs-metrics">
          <span>Round-trip similarity to Stork <strong data-test="rtt-b-sim">{{ recB?.similarity_to_human_english ?? '—' }}</strong></span>
        </div>
        <p class="hrs-note">Tests how stable Stork's English is under machine round-tripping; it says nothing about fidelity to Spyri.</p>
        <p class="hrs-err" *ngIf="recB?.error">{{ recB?.error }}</p>
        <button type="button" class="hrs-btn" (click)="generateB.emit()" [disabled]="busyB || !english" data-test="rtt-b-run">
          {{ busyB ? 'Generating…' : (recB?.status === 'done' ? 'Regenerate' : 'Generate') }}</button>
      </ng-container>
    </div>
  </section>`,
  styles: [`
    .hrs { border: 1px solid #e2e8f0; border-radius: 8px; background: #fff; }
    .hrs-head { width: 100%; display: flex; align-items: center; gap: 10px; padding: 9px 12px; border: 0; background: transparent; cursor: pointer; text-align: left;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }
    .hrs-title { font-size: 13px; font-weight: 700; color: #0f172a; flex: 1; }
    .hrs-score { font-size: 14px; font-weight: 700; color: #1e3a8a; }
    .hrs-score small { font-weight: 400; color: #64748b; }
    .hrs-status { font-size: 11px; font-weight: 600; padding: 2px 8px; border-radius: 999px; background: #f1f5f9; color: #475569; }
    .hrs-status[data-status="Potential disagreement"] { background: #fef3c7; color: #92400e; }
    .hrs-status[data-status="Evaluated"] { background: #e0f2fe; color: #075985; }
    .hrs-status[data-status="Expert reviewed"] { background: #e0e7ff; color: #3730a3; }
    .hrs-status[data-status="Failed"] { background: #fee2e2; color: #991b1b; }
    .hrs-chev { color: #64748b; }
    .hrs-body { border-top: 1px solid #e2e8f0; padding: 12px; display: flex; flex-direction: column; gap: 12px; }
    .hrs-switch { display: inline-flex; flex-wrap: wrap; border: 1px solid #cbd5e1; border-radius: 8px; overflow: hidden; align-self: flex-start; }
    .hrs-switch button { border: 0; border-right: 1px solid #cbd5e1; background: #fff; padding: 6px 12px; font-size: 12px; cursor: pointer; color: #334155; }
    .hrs-switch button:last-child { border-right: 0; }
    .hrs-switch button.on { background: #eff6ff; color: #1d4ed8; font-weight: 700; }

    /* Dimension Selector Bar */
    .hrs-dim-bar { display: flex; flex-wrap: wrap; gap: 6px; padding: 4px 0; border-bottom: 1px solid #f1f5f9; }
    .hrs-dim-tab { display: inline-flex; align-items: center; gap: 5px; padding: 4px 10px; border-radius: 6px; border: 1px solid #e2e8f0; background: #f8fafc; color: #475569; font-size: 12px; cursor: pointer; transition: all 120ms ease; }
    .hrs-dim-tab:hover { background: #f1f5f9; color: #0f172a; }
    .hrs-dim-tab--active { background: #eff6ff; border-color: #3b82f6; color: #1d4ed8; font-weight: 600; }
    .hrs-dim-name { font-weight: 500; }
    .hrs-dim-badge { background: #dbeafe; color: #1e40af; font-size: 10.5px; font-weight: 700; padding: 1px 5px; border-radius: 999px; }
    .hrs-dim-na { color: #94a3b8; font-size: 10px; font-style: italic; }

    /* Score Metrics Strip */
    .hrs-metrics { display: flex; flex-wrap: wrap; gap: 8px 20px; font-size: 12.5px; color: #475569; align-items: center; background: #f8fafc; padding: 8px 12px; border-radius: 6px; }
    .hrs-metrics strong { color: #0f172a; }

    /* Legend */
    .hrs-legend { display: flex; flex-wrap: wrap; gap: 12px; font-size: 11.5px; color: #475569; }
    .hrs-legend-item { display: inline-flex; align-items: center; gap: 5px; }
    .hrs-swatch { width: 12px; height: 12px; border-radius: 2px; display: inline-block; }
    .hrs-swatch.p-preserved { background: #DCFCE7; border: 1px solid #15803D; }
    .hrs-swatch.p-changed { background: #FEF3C7; border: 1px solid #D97706; }
    .hrs-swatch.p-lost { background: #FEE2E2; border: 1px solid #DC2626; }
    .hrs-swatch.p-added { background: #F3E8FF; border: 1px solid #9333EA; }
    .hrs-swatch.p-uncertain { background: #F1F5F9; border: 1px dashed #64748B; }

    /* Two Columns */
    .hrs-cols { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
    .hrs-cols--two { grid-template-columns: 1fr 1fr; gap: 16px; }
    @media (max-width: 800px) { .hrs-cols, .hrs-cols--two { grid-template-columns: minmax(0, 1fr); } }
    .hrs-col { display: flex; flex-direction: column; gap: 6px; }
    .hrs-col-head { display: flex; align-items: center; justify-content: space-between; }
    .hrs-lbl { display: block; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .05em; color: #64748b; }
    .hrs-read { font-family: Georgia, 'Palatino Linotype', serif; font-size: 15px; line-height: 1.6; color: #0f172a; background: #fff; padding: 12px; border-radius: 6px; border: 1px solid #e2e8f0; min-height: 80px; }
    .hrs-cols p { margin: 0; font-family: Georgia, 'Palatino Linotype', serif; font-size: 15px; line-height: 1.55; color: #0f172a; white-space: pre-line; }
    .hrs-cols p.hrs-muted, .hrs-muted { font-family: inherit; font-size: 12.5px; color: #94a3b8; }
    .hrs-note { margin: 0; font-size: 11.5px; color: #64748b; }
    .hrs-err { margin: 0; font-size: 12px; color: #b91c1c; }
    .hrs-actions { display: flex; gap: 10px; align-items: center; }
    .hrs-btn { height: 32px; padding: 0 14px; border: 1px solid #2563eb; background: #fff; color: #1d4ed8; border-radius: 6px;
      font-size: 12.5px; font-weight: 600; cursor: pointer; }
    .hrs-btn:disabled { opacity: .5; cursor: default; }

    /* Collapsed Research Details */
    .hrs-research { border: 1px solid #e2e8f0; border-radius: 6px; padding: 6px 10px; font-size: 12px; background: #fafafa; }
    .hrs-research summary { cursor: pointer; font-weight: 600; color: #475569; }
    .hrs-research-content { margin-top: 8px; }
    .hrs-dl { margin: 0; display: grid; grid-template-columns: 140px 1fr; gap: 4px 12px; font-size: 12px; }
    .hrs-dl dt { color: #64748b; font-weight: 500; }
    .hrs-dl dd { margin: 0; color: #0f172a; }
  `],
})
export class HeidiRttSectionComponent {
  @Input() passageId: string | null = null;
  @Input() german: string | null = null;
  @Input() english: string | null = null;
  @Input() recA: RttRecord | null = null;
  @Input() recB: EnRoundTripRecord | null = null;
  @Input() bert: BertScoreRecord | null = null;
  @Input() direct: number | null = null;
  @Input() directScores: Partial<Record<HeidiDimensionKey, number | null>> = {};
  @Input() busyA = false;
  @Input() busyB = false;
  @Input() errorA: string | null = null;
  @Input() expanded = false;
  @Input() selectedDimension: HeidiDimensionKey = 'semantic';
  @Input() activeIds: (string | null)[] = [];
  @Input() rttPhrasesHuman: HeidiHl[] = [];
  @Input() rttPhrasesAi: HeidiHl[] = [];
  @Input() rttDimensions: Partial<Record<HeidiDimensionKey, HeidiRttDimensionAssessment>> = {};

  @Output() generateA = new EventEmitter<void>();
  @Output() generateB = new EventEmitter<void>();
  @Output() dimensionChange = new EventEmitter<HeidiDimensionKey>();
  @Output() pickRttPhrase = new EventEmitter<{ sentenceId: string | null; phraseId: string | null }>();

  mode: 'de' | 'en' = 'de';

  readonly dims: { key: HeidiDimensionKey; label: string; short: string }[] = [
    { key: 'semantic', label: 'Semantic', short: 'SEM' },
    { key: 'emotion', label: 'Emotion', short: 'EMO' },
    { key: 'imagery', label: 'Metaphor & Imagery', short: 'MET' },
    { key: 'tone', label: 'Tone', short: 'TON' },
    { key: 'voice', label: 'Character Voice', short: 'VOI' },
    { key: 'cultural', label: 'Cultural & Archaic', short: 'CUL' },
    { key: 'omissions', label: 'Omissions & Additions', short: 'OMI' },
    { key: 'wordplay', label: 'Wordplay', short: 'WPL' },
  ];

  get statusA(): string { return rttStatusLabel(this.recA); }

  get aiEnglish(): string | null {
    return this.recA?.back_translated_english ?? null;
  }

  get headScore(): number | null {
    if (this.rttDimensions && this.rttDimensions.semantic?.score !== null && this.rttDimensions.semantic?.score !== undefined) {
      return this.rttDimensions.semantic.score;
    }
    return this.recA?.rtt_semantic_score ?? null;
  }

  get currentDirectScore(): number | null {
    if (this.directScores && this.directScores[this.selectedDimension] !== undefined) {
      return this.directScores[this.selectedDimension] ?? null;
    }
    return this.selectedDimension === 'semantic' ? this.direct : null;
  }

  get directScoreDisplay(): string {
    const s = this.currentDirectScore;
    if (s === null || s === undefined) { return 'Not evaluated'; }
    return s + '/100';
  }

  get currentRttScore(): number | null {
    const assessed = this.rttDimensions?.[this.selectedDimension];
    if (assessed && assessed.score !== undefined) {
      return assessed.score;
    }
    if (this.selectedDimension === 'semantic') {
      return this.recA?.rtt_semantic_score ?? null;
    }
    return null;
  }

  get rttScoreDisplay(): string {
    const s = this.currentRttScore;
    if (s === null) {
      const assessed = this.rttDimensions?.[this.selectedDimension];
      if (assessed?.status === 'not_applicable') { return 'N/A'; }
      return '—';
    }
    return String(s);
  }

  get currentDiff(): number | null {
    const d = this.currentDirectScore;
    const r = this.currentRttScore;
    if (d === null || r === null) { return null; }
    return Math.round(Math.abs(d - r) * 10) / 10;
  }

  getDimScore(dim: HeidiDimensionKey): number | null {
    return this.rttDimensions?.[dim]?.score ?? (dim === 'semantic' ? this.recA?.rtt_semantic_score ?? null : null);
  }

  selectDim(dim: HeidiDimensionKey): void {
    this.selectedDimension = dim;
    this.dimensionChange.emit(dim);
  }

  onPick(ev: { sentenceId: string | null; phraseId: string | null }): void {
    this.pickRttPhrase.emit(ev);
  }
}
