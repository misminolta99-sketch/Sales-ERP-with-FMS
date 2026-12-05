// Date-range picker with presets (This month, This financial year…) and custom dates.
//   <DateRange value={{from, to}} onChange={(r) => ...} />
import { useState } from 'react';
import { PRESETS, matchPreset, presetRange } from '../lib/dates';

export default function DateRange({ value, onChange }) {
  const current = matchPreset(value);
  const [custom, setCustom] = useState(current === 'custom');
  const showDates = custom || current === 'custom';

  return (
    <div className="flex flex-wrap items-end gap-2">
      <label>
        <span className="label">Period</span>
        <select
          className="input py-1.5"
          value={showDates ? 'custom' : current}
          onChange={(e) => {
            const key = e.target.value;
            setCustom(key === 'custom');
            if (key !== 'custom') onChange(presetRange(key));
          }}
        >
          {PRESETS.map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {showDates && (
        <>
          <label className="w-[148px]">
            <span className="label">From</span>
            <input
              type="date"
              className="input py-1.5"
              value={value.from || ''}
              max={value.to || undefined}
              onChange={(e) => onChange({ ...value, from: e.target.value })}
            />
          </label>
          <label className="w-[148px]">
            <span className="label">To</span>
            <input
              type="date"
              className="input py-1.5"
              value={value.to || ''}
              min={value.from || undefined}
              onChange={(e) => onChange({ ...value, to: e.target.value })}
            />
          </label>
        </>
      )}
    </div>
  );
}
