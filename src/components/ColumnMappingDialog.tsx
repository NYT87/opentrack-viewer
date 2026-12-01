import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Modal } from './Modal';
import { ACTIVITY_SPORT_LABELS, type ActivitySport } from '../domain/activity';
import {
  DELIMITERS,
  FIELD_SPEC,
  FIELD_SPECS,
  mappingIsUsable,
  suggestColumns,
  suggestSport,
  type ColumnChoice,
  type ColumnMapping,
  type CsvField,
} from '../parsers/csv/fields';
import { forgetMapping, headerKey, recallMapping, rememberMapping } from '../parsers/csv/mappingMemory';
import { detectDecimal, previewRows } from '../parsers/csv/parseCsv';
import { useColumnMappingStore, type MappingRequest } from '../state/columnMappingStore';

/** The rows shown under the headers: the first ten of the file. */
const SHOWN_ROWS = 10;

const SPORTS = Object.keys(ACTIVITY_SPORT_LABELS) as ActivitySport[];

/**
 * AV-1302 (TD-110). Mounted once in the app shell: when the CSV parser asks which column is what, this is
 * the answer. Every page that opens a file gets it, because it is the parser that asks.
 */
export function ColumnMappingDialog() {
  const pending = useColumnMappingStore((state) => state.pending);
  const serial = useColumnMappingStore((state) => state.serial);
  const cancel = useColumnMappingStore((state) => state.cancel);
  if (!pending) return null;
  return (
    <Modal title="Choose the columns" closeLabel="Cancel column mapping" onClose={cancel}>
      <MappingForm key={serial} request={pending} />
    </Modal>
  );
}

interface FormState {
  delimiter: string;
  decimal: '.' | ',';
  columns: ColumnChoice[];
  /** Chosen by the reader, or taken from a remembered mapping; else the sport follows the columns. */
  sport?: ActivitySport;
  remembered: boolean;
}

function startState(request: MappingRequest, delimiter: string, decimal: '.' | ','): FormState {
  const header = previewRows(request.headText, delimiter, 1)[0] ?? [];
  const recalled = recallMapping(headerKey(header), header.length);
  if (recalled) {
    return { delimiter, decimal: recalled.decimal, columns: recalled.columns, sport: recalled.sport, remembered: true };
  }
  return { delimiter, decimal, columns: suggestColumns(header), remembered: false };
}

function MappingForm({ request }: { request: MappingRequest }) {
  const submit = useColumnMappingStore((state) => state.submit);
  const cancel = useColumnMappingStore((state) => state.cancel);
  const [form, setForm] = useState(() => startState(request, request.delimiter, request.decimal));
  const [remember, setRemember] = useState(true);
  const [forgotten, setForgotten] = useState(false);
  const forgottenRef = useRef<HTMLParagraphElement>(null);
  // The Forget button is gone once pressed: focus goes to what replaces it, so Escape still reaches the dialog.
  useEffect(() => {
    if (forgotten) forgottenRef.current?.focus();
  }, [forgotten]);
  const ids = { delimiter: useId(), decimal: useId(), sport: useId(), help: useId() };

  const rows = useMemo(
    () => previewRows(request.headText, form.delimiter, SHOWN_ROWS + 1),
    [request.headText, form.delimiter],
  );
  const header = rows[0] ?? [];
  const data = rows.slice(1);
  const sport = form.sport ?? suggestSport(form.columns);

  const claimed = form.columns.map((column) => column.field).filter((field) => field !== 'ignore');
  const twice = claimed.find((field, index) => claimed.indexOf(field) !== index);
  const usable = mappingIsUsable(form.columns);
  const problem = twice
    ? `${FIELD_SPEC.get(twice)?.label} is chosen for two columns. Choose it for one.`
    : usable
      ? undefined
      : 'Choose a time column, or both a latitude and a longitude column, to continue.';

  const setColumn = (index: number, field: CsvField) =>
    setForm((state) => ({
      ...state,
      columns: state.columns.map((column, at) =>
        at === index ? { field, ...(FIELD_SPEC.get(field)?.units ? { unit: FIELD_SPEC.get(field)!.units![0]!.id } : {}) } : column,
      ),
    }));
  const setUnit = (index: number, unit: string) =>
    setForm((state) => ({ ...state, columns: state.columns.map((column, at) => (at === index ? { ...column, unit } : column)) }));

  const mapping = (): ColumnMapping => ({ delimiter: form.delimiter, decimal: form.decimal, sport, columns: form.columns });

  return (
    <form
      className="mapping"
      onSubmit={(event) => {
        event.preventDefault();
        if (problem) return;
        const chosen = mapping();
        if (remember) rememberMapping(headerKey(header), chosen);
        submit(chosen);
      }}
    >
      <p className="modal__intro">
        Say what each column of <strong>{request.fileName}</strong> holds. The file is read on this device and
        goes nowhere.
      </p>

      <div className="mapping__options">
        <label className="setting__label" htmlFor={ids.delimiter}>Delimiter</label>
        <select
          id={ids.delimiter}
          className="select"
          value={form.delimiter}
          onChange={(event) => {
            setForgotten(false);
            setForm(startState(request, event.target.value, detectDecimal(request.headText, event.target.value)));
          }}
        >
          {DELIMITERS.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
        <label className="setting__label" htmlFor={ids.decimal}>Decimal separator</label>
        <select
          id={ids.decimal}
          className="select"
          value={form.decimal}
          onChange={(event) => setForm((state) => ({ ...state, decimal: event.target.value as '.' | ',' }))}
        >
          <option value=".">Point (12.5)</option>
          <option value=",">Comma (12,5)</option>
        </select>
        <label className="setting__label" htmlFor={ids.sport}>Sport</label>
        <select
          id={ids.sport}
          className="select"
          value={sport}
          onChange={(event) => setForm((state) => ({ ...state, sport: event.target.value as ActivitySport }))}
        >
          {SPORTS.map((value) => (
            <option key={value} value={value}>{ACTIVITY_SPORT_LABELS[value]}</option>
          ))}
        </select>
      </div>

      {form.remembered && (
        <p className="setting__help" role="status">
          Your remembered choices for files with these columns are filled in.{' '}
          <button
            type="button"
            className="button"
            onClick={() => {
              forgetMapping(headerKey(header));
              setForgotten(true);
              setForm((state) => ({ ...state, columns: suggestColumns(header), sport: undefined, remembered: false }));
            }}
          >
            Forget
          </button>
        </p>
      )}
      {forgotten && <p ref={forgottenRef} tabIndex={-1} className="setting__help" role="status">Forgotten. The columns are set from their names again.</p>}

      <div className="mapping__table" role="region" aria-label="First rows of the file" tabIndex={0}>
        <table>
          <thead>
            <tr>
              {header.map((name, index) => {
                const choice = form.columns[index] ?? { field: 'ignore' as const };
                const units = FIELD_SPEC.get(choice.field)?.units;
                return (
                  <th key={index} scope="col">
                    <span className="mapping__name">{name || `Column ${index + 1}`}</span>
                    <select
                      className="select"
                      aria-label={`What column ${index + 1}, ${name || 'no name'}, holds`}
                      value={choice.field}
                      onChange={(event) => setColumn(index, event.target.value as CsvField)}
                    >
                      {FIELD_SPECS.map((spec) => (
                        <option key={spec.field} value={spec.field}>{spec.label}</option>
                      ))}
                    </select>
                    {units && (
                      <select
                        className="select"
                        aria-label={`Unit of column ${index + 1}, ${name || 'no name'}`}
                        value={choice.unit ?? units[0]!.id}
                        onChange={(event) => setUnit(index, event.target.value)}
                      >
                        {units.map((unit) => (
                          <option key={unit.id} value={unit.id}>{unit.label}</option>
                        ))}
                      </select>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {data.map((row, at) => (
              <tr key={at}>
                {header.map((_, index) => (
                  <td key={index}>{row[index] ?? ''}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <label className="choice">
        <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
        Remember for files with these columns
      </label>
      <p className="setting__help">
        Kept on this device only: which column is what, never a value from the file.
      </p>

      <div className="mapping__actions">
        <p id={ids.help} className="setting__help" role="status">{problem}</p>
        <button type="button" className="button" onClick={cancel}>Cancel</button>
        <button type="submit" className="button button--primary" aria-disabled={Boolean(problem)} aria-describedby={ids.help}>
          Open
        </button>
      </div>
    </form>
  );
}
