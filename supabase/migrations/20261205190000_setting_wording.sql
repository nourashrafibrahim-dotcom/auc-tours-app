-- Clearer description for the partial refund share (it applies after the full-refund deadline).
update setting set description = 'Refund share after the full-refund deadline, until the no-refund cut-off'
where name = 'partial_refund_percent';
