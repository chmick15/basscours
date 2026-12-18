import * as alphaTab from '@coderline/alphatab';
import { jsPDF } from 'jspdf';

let cachedBravuraDataUri: string | null = null;

async function getBravuraDataUri(baseUrl: string): Promise<string | null> {
  if (cachedBravuraDataUri) return cachedBravuraDataUri;
  try {
    const res = await fetch(`${baseUrl}font/Bravura.woff2`);
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    cachedBravuraDataUri = `data:font/woff2;base64,${btoa(binary)}`;
    return cachedBravuraDataUri;
  } catch {
    return null;
  }
}

function injectFontAndWhiteBackdrop(
  svgMarkup: string,
  bravuraDataUri: string | null
): { svg: string; width: number; height: number } {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgMarkup, 'image/svg+xml');
  const svgEl = doc.documentElement;

  const widthAttr = Number(svgEl.getAttribute('width')?.replace('px', '')) || 794;
  const heightAttr = Number(svgEl.getAttribute('height')?.replace('px', '')) || 300;

  if (!svgEl.getAttribute('xmlns')) {
    svgEl.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  }
  if (!svgEl.getAttribute('viewBox')) {
    svgEl.setAttribute('viewBox', `0 0 ${widthAttr} ${heightAttr}`);
  }

  const styleEl = doc.createElementNS('http://www.w3.org/2000/svg', 'style');
  const fontFace = bravuraDataUri
    ? `@font-face { font-family: 'alphaTab'; src: url('${bravuraDataUri}') format('woff2'); font-weight: normal; font-style: normal; }`
    : '';
  styleEl.textContent = `
    ${fontFace}
    .at { font-family: 'alphaTab', 'Bravura', serif; }
    text { font-family: 'Plus Jakarta Sans', 'Helvetica Neue', Arial, sans-serif; }
  `;
  svgEl.insertBefore(styleEl, svgEl.firstChild);

  const serializer = new XMLSerializer();
  return {
    svg: serializer.serializeToString(svgEl),
    width: widthAttr,
    height: heightAttr,
  };
}

async function renderSvgToCanvasDataUrl(
  svgString: string,
  width: number,
  height: number
): Promise<{ dataUrl: string; width: number; height: number }> {
  const pixelRatio = 2;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * pixelRatio));
  canvas.height = Math.max(1, Math.round(height * pixelRatio));
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Contexte Canvas 2D indisponible pour la génération PDF.');
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Erreur de rastérisation SVG vers PDF.'));
      image.src = url;
    });
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return {
      dataUrl: canvas.toDataURL('image/png'),
      width,
      height,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export interface PdfExportOptions {
  baseUrl: string;
  title: string;
  artist?: string;
  tempoBpm: number;
  modeLabel?: string;
}

export async function exportScoreToPdf(
  score: alphaTab.model.Score,
  visibleTrackIndexes: number[],
  baseSettings: alphaTab.Settings,
  options: PdfExportOptions
): Promise<void> {
  const printSettings = new alphaTab.Settings();
  printSettings.core.fontDirectory = baseSettings.core.fontDirectory;
  printSettings.core.engine = 'svg';
  printSettings.core.useWorkers = false;
  printSettings.core.enableLazyLoading = false;
  printSettings.player.enablePlayer = false;
  printSettings.display.scale = 0.88;
  printSettings.display.stretchForce = 0.9;
  printSettings.notation.elements.set(alphaTab.NotationElement.TrackNames, true);

  const renderWidth = 794;
  const svgChunks: string[] = [];

  await new Promise<void>((resolve, reject) => {
    const renderer = new alphaTab.rendering.ScoreRenderer(printSettings);
    renderer.width = renderWidth;

    const timeout = window.setTimeout(() => {
      renderer.destroy();
      reject(new Error('Délai dépassé pendant le rendu PDF de la partition.'));
    }, 25000);

    renderer.partialRenderFinished.on((e) => {
      if (typeof e.renderResult === 'string' && e.renderResult.trim()) {
        svgChunks.push(e.renderResult);
      }
    });

    renderer.renderFinished.on(() => {
      window.clearTimeout(timeout);
      renderer.destroy();
      resolve();
    });

    const tracksToRender = visibleTrackIndexes
      .map((idx) => score.tracks[idx])
      .filter((t): t is alphaTab.model.Track => Boolean(t));

    if (tracksToRender.length === 0 && score.tracks[0]) {
      tracksToRender.push(score.tracks[0]);
    }
    renderer.renderTracks(tracksToRender);
  });

  if (svgChunks.length === 0) {
    throw new Error('Aucune portée générée pour l’export PDF.');
  }

  const bravuraDataUri = await getBravuraDataUri(options.baseUrl);
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidthMm = pdf.internal.pageSize.getWidth();
  const pageHeightMm = pdf.internal.pageSize.getHeight();
  const marginX = 12;
  const marginTop = 14;
  const marginBottom = 14;
  const usableWidthMm = pageWidthMm - marginX * 2;

  // Document header on page 1
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(17);
  pdf.setTextColor(25, 20, 38);
  pdf.text(options.title || 'Partition', marginX, marginTop + 2);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10);
  pdf.setTextColor(95, 86, 120);
  const metaLine = [
    options.artist,
    `${Math.round(options.tempoBpm)} BPM`,
    `${score.masterBars.length} mesures`,
    options.modeLabel,
  ]
    .filter(Boolean)
    .join('  ·  ');
  pdf.text(metaLine, marginX, marginTop + 8);

  pdf.setDrawColor(102, 51, 153);
  pdf.setLineWidth(0.45);
  pdf.line(marginX, marginTop + 11, pageWidthMm - marginX, marginTop + 11);

  let cursorY = marginTop + 16;

  for (const rawSvg of svgChunks) {
    const prepared = injectFontAndWhiteBackdrop(rawSvg, bravuraDataUri);
    const raster = await renderSvgToCanvasDataUrl(
      prepared.svg,
      prepared.width,
      prepared.height
    );

    const drawHeightMm = (raster.height / Math.max(1, raster.width)) * usableWidthMm;

    if (cursorY + drawHeightMm > pageHeightMm - marginBottom && cursorY > marginTop + 20) {
      pdf.addPage();
      cursorY = marginTop;
    }

    const fitHeightMm = Math.min(drawHeightMm, pageHeightMm - marginBottom - cursorY);
    const fitWidthMm =
      fitHeightMm < drawHeightMm
        ? (fitHeightMm / drawHeightMm) * usableWidthMm
        : usableWidthMm;

    pdf.addImage(raster.dataUrl, 'PNG', marginX, cursorY, fitWidthMm, fitHeightMm);
    cursorY += fitHeightMm + 3;
  }

  // Page footer numbering
  const totalPages = pdf.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    pdf.setPage(p);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.5);
    pdf.setTextColor(125, 118, 145);
    pdf.text(
      `${options.title}${options.artist ? ` — ${options.artist}` : ''}`,
      marginX,
      pageHeightMm - 6
    );
    pdf.text(`Page ${p} / ${totalPages}`, pageWidthMm - marginX, pageHeightMm - 6, {
      align: 'right',
    });
  }

  const slug = `${options.title}-${options.artist || 'partition'}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  pdf.save(`${slug || 'partition'}.pdf`);
}
