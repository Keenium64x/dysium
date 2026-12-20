// A method's chart as ECharts options. Colours are the theme's own: one line
// carries the answer, the others are told apart by their dashes as well.
const DASHES = ["solid", "dashed", "dotted", [10, 4, 2, 4]]

export const themeInk = (element) => {
  const style = getComputedStyle(element), read = (name) => style.getPropertyValue(name).trim() || "currentColor"
  return { series: [read("--theme-primary"), read("--theme-text"), read("--theme-text-muted"), read("--theme-text-muted")], text: read("--theme-text"), muted: read("--theme-text-muted"), rule: read("--theme-border"), surface: read("--theme-surface-raised"), font: style.fontFamily }
}

export const shortNumber = (value) => typeof value !== "number" ? `${value ?? ""}` : new Intl.NumberFormat(undefined, { maximumFractionDigits: Math.abs(value) >= 100 ? 0 : Math.abs(value) >= 1 ? 2 : 4 }).format(value)

export function chartOption(chart, ink) {
  const words = chart.x.some((value) => typeof value === "string"), many = chart.series.length > 1
  const axis = { axisLine: { lineStyle: { color: ink.rule } }, axisTick: { show: false }, axisLabel: { color: ink.muted, fontFamily: ink.font, hideOverlap: true }, nameLocation: "middle", nameTextStyle: { color: ink.muted, fontFamily: ink.font } }
  const value = { ...axis, type: "value", scale: chart.kind !== "bar", splitLine: { lineStyle: { color: ink.rule, width: 1 } }, axisLabel: { ...axis.axisLabel, formatter: shortNumber } }
  return {
    animation: false, aria: { enabled: true }, textStyle: { fontFamily: ink.font, color: ink.text },
    grid: { left: 8, right: 24, top: (many ? 40 : 16) + (chart.y_label ? 20 : 0), bottom: chart.x_label ? 32 : 8, containLabel: true },
    legend: many ? { top: 0, left: 0, textStyle: { color: ink.text, fontFamily: ink.font }, itemWidth: 28 } : undefined,
    tooltip: { trigger: chart.kind === "scatter" ? "item" : "axis", confine: true, backgroundColor: ink.surface, borderColor: ink.rule, textStyle: { color: ink.text, fontFamily: ink.font }, valueFormatter: shortNumber },
    xAxis: words ? { ...axis, type: "category", data: chart.x, name: chart.x_label, nameGap: 28 } : { ...value, splitLine: { show: false }, scale: true, name: chart.x_label, nameGap: 28 },
    yAxis: { ...value, name: chart.y_label, nameLocation: "end", nameGap: 12, nameTextStyle: { ...axis.nameTextStyle, align: "left", padding: [0, 0, 0, -24] } },
    series: chart.series.map((one, index) => {
      const colour = ink.series[index % ink.series.length], data = words ? one.y : one.y.map((y, at) => [chart.x[at], y])
      const marks = index || !chart.marks?.length ? undefined : { silent: true, symbol: "none", label: { color: ink.text, fontFamily: ink.font, formatter: ({ value: at }) => shortNumber(at) }, lineStyle: { color: ink.text, type: "dashed" }, data: chart.marks.map((at) => ({ xAxis: at })) }
      const shared = { name: one.name, data, color: colour, emphasis: { disabled: true }, markLine: marks }
      if (one.dots || chart.kind === "scatter") return { ...shared, type: "scatter", symbolSize: 8, symbol: ["circle", "diamond", "triangle", "rect"][index % 4] }
      if (chart.kind === "bar") return { ...shared, type: "bar", barMaxWidth: 28, itemStyle: { color: colour, opacity: index ? 0.55 : 1, borderRadius: [4, 4, 0, 0] } }
      return { ...shared, type: "line", symbol: one.y.filter((y) => y !== null).length < 3 ? "circle" : "none", connectNulls: false, step: chart.kind === "step" ? "end" : undefined, lineStyle: { width: 2, color: colour, type: DASHES[index % DASHES.length] } }
    }),
  }
}

// The same numbers as rows, for anyone the picture does not serve.
export const chartRows = (chart) => ({ columns: [chart.x_label || "", ...chart.series.map((one) => one.name)], rows: chart.x.map((x, at) => [x, ...chart.series.map((one) => one.y[at])]) })
