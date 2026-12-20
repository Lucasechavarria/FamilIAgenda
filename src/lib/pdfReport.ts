import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { AIOptimizationResponse, MetricsData, MetricsRange } from '../types';

export const generateWeeklyReport = async (
  metrics: MetricsData,
  familyName: string,
  range: MetricsRange,
  aiInsights: AIOptimizationResponse | null = null
) => {
  const doc = new jsPDF();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const bottomLimit = pageHeight - 28;

  const primaryColor: [number, number, number] = [6, 182, 212];
  const accentColor: [number, number, number] = [16, 185, 129];
  const secondaryColor: [number, number, number] = [217, 70, 239];
  const textColor: [number, number, number] = [15, 23, 42];
  const lightTextColor: [number, number, number] = [100, 116, 139];

  const rangeText = range === 'week' ? 'Semanal' : range === 'month' ? 'Mensual' : 'Histórico';
  const dateStr = new Date().toLocaleDateString('es-ES', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  // Header
  doc.setFillColor(...primaryColor);
  doc.roundedRect(20, 15, 12, 12, 2, 2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(255, 255, 255);
  doc.text('IA', 26, 23, { align: 'center' });

  doc.setFontSize(22);
  doc.setTextColor(...primaryColor);
  doc.text('FamilIAgenda', 36, 25);

  doc.setFontSize(14);
  doc.setTextColor(...textColor);
  doc.text(`Reporte de Actividad ${rangeText}`, 20, 40);

  doc.setDrawColor(...primaryColor);
  doc.setLineWidth(0.5);
  doc.line(20, 45, pageWidth - 20, 45);

  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...lightTextColor);
  doc.text(`Familia: ${familyName}`, 20, 54);
  doc.text(`Generado: ${dateStr}`, pageWidth - 20, 54, { align: 'right' });

  // KPIs
  doc.setFontSize(13);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...primaryColor);
  doc.text('Resumen de Rendimiento', 20, 68);

  const completionRate =
    metrics.totalEvents > 0
      ? Math.round((metrics.completedEvents / metrics.totalEvents) * 100)
      : 0;

  const drawMetricCard = (
    x: number,
    y: number,
    label: string,
    value: string,
    color: [number, number, number]
  ) => {
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(x, y, 41, 26, 2, 2, 'F');
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.1);
    doc.roundedRect(x, y, 41, 26, 2, 2, 'D');

    doc.setFontSize(7.5);
    doc.setTextColor(...lightTextColor);
    doc.text(label.toUpperCase(), x + 20.5, y + 9, { align: 'center' });

    doc.setFontSize(15);
    doc.setTextColor(...color);
    doc.setFont('helvetica', 'bold');
    doc.text(value, x + 20.5, y + 19, { align: 'center' });
  };

  drawMetricCard(20, 74, 'Total Eventos', String(metrics.totalEvents), primaryColor);
  drawMetricCard(65, 74, 'Completados', String(metrics.completedEvents), accentColor);
  drawMetricCard(110, 74, 'Pendientes', String(metrics.pendingEvents), [245, 158, 11]);
  drawMetricCard(155, 74, '% de Éxito', `${completionRate}%`, secondaryColor);

  // Línea resumen de tareas
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...lightTextColor);
  doc.text(
    `Tareas: ${metrics.completedTasks} completadas de ${metrics.totalTasks} totales (${metrics.pendingTasks} pendientes)`,
    20,
    108
  );

  let currentY = 120;

  if (aiInsights?.analisis) {
    doc.setFontSize(13);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...primaryColor);
    doc.text('Análisis del Asistente IA', 20, currentY);

    doc.setFillColor(240, 249, 255);
    const splitAnalysis = doc.splitTextToSize(aiInsights.analisis, pageWidth - 50) as string[];
    const boxHeight = Math.max(20, splitAnalysis.length * 5 + 10);
    doc.roundedRect(20, currentY + 4, pageWidth - 40, boxHeight, 2, 2, 'F');

    doc.setFontSize(9);
    doc.setFont('helvetica', 'italic');
    doc.setTextColor(...textColor);
    doc.text(splitAnalysis, 25, currentY + 12);

    currentY += boxHeight + 16;
  }

  // Categorías
  if (currentY + 24 > bottomLimit) {
    doc.addPage();
    currentY = 20;
  }

  doc.setFontSize(13);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...primaryColor);
  doc.text('Distribución por Categoría', 20, currentY);

  const categoryLabels: Record<string, { name: string; color: [number, number, number] }> = {
    work: { name: 'Trabajo', color: [59, 130, 246] },
    school: { name: 'Escuela', color: [99, 102, 241] },
    health: { name: 'Salud', color: [239, 68, 68] },
    leisure: { name: 'Ocio', color: [16, 185, 129] },
    personal: { name: 'Personal', color: [6, 182, 212] },
    family: { name: 'Familia', color: [139, 92, 246] },
    home: { name: 'Hogar', color: [14, 165, 233] },
    general: { name: 'General', color: [100, 116, 139] },
    other: { name: 'Otro', color: [148, 163, 184] },
  };

  const entries = Object.entries(metrics.categoryBreakdown);
  let yPos = currentY + 9;
  for (const [key, count] of entries) {
    if (yPos + 11 > bottomLimit) {
      doc.addPage();
      yPos = 22;
    }
    const cat = categoryLabels[key] ?? { name: key, color: lightTextColor };
    const pct = metrics.totalEvents > 0 ? count / metrics.totalEvents : 0;

    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...textColor);
    doc.text(cat.name, 20, yPos + 5);

    doc.setFillColor(241, 245, 249);
    doc.roundedRect(55, yPos + 1, 100, 5, 1, 1, 'F');

    doc.setFillColor(...cat.color);
    doc.roundedRect(55, yPos + 1, Math.max(1, 100 * pct), 5, 1, 1, 'F');

    doc.text(`${count} (${Math.round(pct * 100)}%)`, 160, yPos + 5);
    yPos += 11;
  }

  let tableStartY = entries.length > 0 ? yPos + 8 : currentY + 14;
  if (tableStartY + 28 > bottomLimit) {
    doc.addPage();
    tableStartY = 20;
  }

  // Tabla por miembro (API moderna jspdf-autotable v5)
  autoTable(doc, {
    startY: tableStartY,
    margin: { bottom: 22 },
    head: [['Miembro', 'Asignadas', 'Completadas', '% Éxito', 'Puntos XP']],
    body: metrics.memberStats.map((m) => [
      m.user_name,
      m.assigned_count,
      m.completed_count,
      `${m.completion_rate}%`,
      m.points,
    ]),
    theme: 'grid',
    headStyles: { fillColor: primaryColor, halign: 'center', fontSize: 10 },
    columnStyles: {
      0: { fontStyle: 'bold' },
      1: { halign: 'center' },
      2: { halign: 'center' },
      3: { halign: 'center', textColor: primaryColor, fontStyle: 'bold' },
      4: { halign: 'center' },
    },
    styles: { font: 'helvetica', fontSize: 9, cellPadding: 4 },
  });

  const totalPages = doc.getNumberOfPages();
  const footerY = pageHeight - 12;
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFontSize(8);
    doc.setFont('helvetica', 'italic');
    doc.setTextColor(...lightTextColor);
    doc.text(
      `Generado por FamilIAgenda — Organización familiar inteligente. (${p}/${totalPages})`,
      pageWidth / 2,
      footerY,
      { align: 'center' }
    );
  }

  const safeFamilyName =
    familyName
      .replace(/[\\/:*?"<>|]+/g, '')
      .trim()
      .replace(/\s+/g, '_') || 'Familia';

  doc.save(`Reporte_${rangeText}_${safeFamilyName}.pdf`);
};
