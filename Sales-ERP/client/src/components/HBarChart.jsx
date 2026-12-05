// Bar charts (Recharts). Colours follow the meaning, not the position:
//   won = blue, lost = orange, primary (any single measure) = blue.
// Checked for colour-blind readers in light and dark mode.
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useTheme } from '../lib/theme';

const SERIES_COLORS = {
  primary: { light: '#2a78d6', dark: '#3987e5' },
  won: { light: '#2a78d6', dark: '#3987e5' },
  lost: { light: '#eb6834', dark: '#d95926' },
};

function useChartTheme() {
  const { dark } = useTheme();
  return {
    dark,
    ink: dark ? '#c3c2b7' : '#52514e',
    grid: dark ? '#2e2e2c' : '#ecebe8',
    tooltip: {
      background: dark ? '#1a1a19' : '#fff',
      border: `1px solid ${dark ? '#2e2e2c' : '#ecebe8'}`,
      borderRadius: 8,
      fontSize: 12,
      color: dark ? '#f0efec' : '#0b0b0b',
    },
    color: (key) => (SERIES_COLORS[key] ?? SERIES_COLORS.primary)[dark ? 'dark' : 'light'],
  };
}

/**
 * Horizontal bars — good for names (parties, items, reasons).
 * @param data    [{ label, lost: 3, won: 5 }, ...]
 * @param series  [{ key: 'lost', name: 'Lost', color?: 'lost' }]  — 1 series = no legend box
 * @param format  how to show numbers (e.g. ₹ short form)
 */
export default function HBarChart({ data, series, height, format = (v) => v, labelWidth = 150 }) {
  const t = useChartTheme();
  const h = height ?? Math.max(120, data.length * (series.length > 1 ? 44 : 32) + 40);

  return (
    <div style={{ height: h }} className="w-full">
      <ResponsiveContainer>
        <BarChart
          data={data}
          layout="vertical"
          margin={{ top: 4, right: 48, bottom: 4, left: 4 }}
          barGap={2}
        >
          <CartesianGrid horizontal={false} stroke={t.grid} />
          <XAxis
            type="number"
            allowDecimals={false}
            tick={{ fill: t.ink, fontSize: 11 }}
            tickFormatter={format}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            type="category"
            dataKey="label"
            width={labelWidth}
            tick={{ fill: t.ink, fontSize: 12 }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            cursor={{ fill: t.dark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)' }}
            contentStyle={t.tooltip}
            formatter={(v, name) => [format(v), name]}
          />
          {series.length > 1 && (
            <Legend
              iconType="circle"
              iconSize={8}
              wrapperStyle={{ fontSize: 12 }}
              formatter={(value) => <span style={{ color: t.ink }}>{value}</span>}
            />
          )}
          {series.map((s) => (
            <Bar
              key={s.key}
              dataKey={s.key}
              name={s.name}
              fill={t.color(s.color ?? s.key)}
              radius={[0, 4, 4, 0]}
              barSize={14}
              isAnimationActive={false}
            >
              <LabelList
                dataKey={s.key}
                position="right"
                formatter={format}
                style={{ fill: t.ink, fontSize: 11 }}
              />
            </Bar>
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Vertical bars — good for time (months). One measure, one colour. */
export function VBarChart({ data, dataKey, name, format = (v) => v, extra, height = 240 }) {
  const t = useChartTheme();
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 16, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke={t.grid} />
          <XAxis
            dataKey="label"
            tick={{ fill: t.ink, fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            tick={{ fill: t.ink, fontSize: 11 }}
            tickFormatter={format}
            axisLine={false}
            tickLine={false}
            width={56}
          />
          <Tooltip
            cursor={{ fill: t.dark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)' }}
            contentStyle={t.tooltip}
            formatter={(v, n, item) => [
              extra ? `${format(v)} · ${extra(item.payload)}` : format(v),
              name,
            ]}
          />
          <Bar
            dataKey={dataKey}
            name={name}
            fill={t.color('primary')}
            radius={[4, 4, 0, 0]}
            maxBarSize={36}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** A single trend line (e.g. weekly on-time %). One measure, one colour. */
export function LineTrend({ data, dataKey, name, format = (v) => v, extra, height = 220, domain }) {
  const t = useChartTheme();
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 12, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke={t.grid} />
          <XAxis
            dataKey="label"
            tick={{ fill: t.ink, fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            tick={{ fill: t.ink, fontSize: 11 }}
            tickFormatter={format}
            axisLine={false}
            tickLine={false}
            width={44}
            domain={domain}
          />
          <Tooltip
            contentStyle={t.tooltip}
            formatter={(v, n, item) => [
              extra ? `${format(v)} · ${extra(item.payload)}` : format(v),
              name,
            ]}
          />
          <Line
            type="monotone"
            dataKey={dataKey}
            name={name}
            stroke={t.color('primary')}
            strokeWidth={2}
            dot={{ r: 4, strokeWidth: 2, fill: t.dark ? '#1a1a19' : '#fff' }}
            activeDot={{ r: 5 }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
