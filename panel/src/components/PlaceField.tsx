import { parsePoint } from '@pet-tracker/domain';
import { NOVI_SAD } from '@pet-tracker/web-map';
import { useState } from 'react';
import { MapView } from './MapView';
import { Button, Field } from './ui';

/** A place chosen with a click. The coordinates can also be typed or pasted. */
export function PlaceField({
  value,
  onChange,
  ...field
}: {
  value: string;
  onChange: (value: string) => void;
  name: string;
  label: string;
  error?: string;
}) {
  const place = parsePoint(value);
  // The map moves only when the place was not chosen on the map itself.
  const [clicked, setClicked] = useState('');
  const [focusKey, setFocusKey] = useState(value);
  if (value !== clicked && value !== focusKey) setFocusKey(value);
  return (
    <div className="flex flex-col gap-3">
      <MapView
        label={`${field.label} na mapi`}
        className="border-control-border h-80 rounded-lg border"
        content={{
          markers: place ? [{ ...place, id: 'place', kind: 'PIN', label: field.label }] : [],
        }}
        focus={[place ?? NOVI_SAD]}
        focusKey={focusKey}
        onClick={({ lat, lon }) => {
          const text = `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
          setClicked(text);
          onChange(text);
        }}
      />
      <div className="flex items-start gap-3">
        <div className="flex-1">
          <Field
            {...field}
            autoComplete="off"
            hint="Kliknite na mapu ili unesite koordinate, na primer 45.2571, 19.8479."
            value={value}
            onChange={(event) => onChange(event.target.value)}
          />
        </div>
        {value && (
          <div className="pt-7.5">
            <Button type="button" kind="secondary" onClick={() => onChange('')}>
              Ukloni
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
