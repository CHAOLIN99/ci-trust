// A rule that returns no finding did not fire. That is not proof: its input may have been missing.
export interface Finding {
  rule: 'R1' | 'R2' | 'R3' | 'R4' | 'R5' | 'R6';
  evidence: string;
}
