export type ReferrerPolicyType = 'no-referrer' | 'strict-origin-when-cross-origin';

export interface StreamServerMeta {
  id: string;
  label: string;
  disabled?: boolean;
  supportsSubtitle?: boolean;
  supportsSandbox?: boolean;
  referrerPolicy: ReferrerPolicyType;
}

export const STREAM_SERVERS: StreamServerMeta[] = [
  {
    id: 'server1',
    label: 'Server 1',
    referrerPolicy: 'strict-origin-when-cross-origin',
  },
  {
    id: 'server2',
    label: 'Server 2',
    disabled: true,
    referrerPolicy: 'no-referrer',
  },
  {
    id: 'server3',
    label: 'Server 3',
    supportsSandbox: true,
    referrerPolicy: 'no-referrer',
  },
  {
    id: 'server4',
    label: 'Server 4',
    referrerPolicy: 'no-referrer',
  },
  {
    id: 'server5',
    label: 'Server 5',
    supportsSubtitle: true,
    referrerPolicy: 'no-referrer',
  },
  {
    id: 'server6',
    label: 'Server 6',
    referrerPolicy: 'no-referrer',
  },
  {
    id: 'server7',
    label: 'Server 7',
    referrerPolicy: 'no-referrer',
  },
];
