export interface VoiceOption {
  value: string;
  label: string;
  profile: string;
}

export const VOICE_OPTIONS: VoiceOption[] = [
  {
    value: 'Aoede',
    label: 'Aoede — Feminina · Suave e natural (Padrão)',
    profile: 'Feminina · Suave e natural',
  },
  {
    value: 'Kore',
    label: 'Kore — Feminina · Clara e firme',
    profile: 'Feminina · Clara e firme',
  },
  {
    value: 'Leda',
    label: 'Leda — Feminina · Jovem e expressiva',
    profile: 'Feminina · Jovem e expressiva',
  },
  {
    value: 'Zephyr',
    label: 'Zephyr — Feminina · Leve e dinâmica',
    profile: 'Feminina · Leve e dinâmica',
  },
  {
    value: 'Puck',
    label: 'Puck — Masculina · Descontraída e ágil',
    profile: 'Masculina · Descontraída e ágil',
  },
  {
    value: 'Charon',
    label: 'Charon — Masculina · Grave e serena',
    profile: 'Masculina · Grave e serena',
  },
  {
    value: 'Fenrir',
    label: 'Fenrir — Masculina · Forte e marcante',
    profile: 'Masculina · Forte e marcante',
  },
  {
    value: 'Orus',
    label: 'Orus — Masculina · Firme e objetiva',
    profile: 'Masculina · Firme e objetiva',
  },
];
