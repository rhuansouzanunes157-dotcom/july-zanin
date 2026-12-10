// Várias unidades (filiais): cadastro em settings/salon.units, cada profissional pertence a uma.
// Preparado para crescer: a agenda filtra por unidade e a página de agendamento pergunta a unidade.
export const unitsOf = (salon) => (salon?.units || []).filter((u) => u && u.active !== false && u.name);
export const multiUnit = (salon, has) => has('unidades') && unitsOf(salon).length >= 2;
export const proInUnit = (p, unitId) => !unitId || (p.unitId || '') === unitId;
