-- Subió el sueldo mínimo: el tope de la planilla de movilidad/alimentación pasa de S/ 40 a S/ 49
-- por trabajador y día. Solo cambia a las empresas que seguían en S/ 40 (si alguna ya tenía otro
-- valor, se respeta). Las planillas ya registradas no cambian; el tope nuevo vale para las que vengan.
-- Desde ahora tesorería también lo puede cambiar en Tesorería → Cajas.
alter table empresas alter column tope_planilla_dia set default 49;
update empresas set tope_planilla_dia = 49 where tope_planilla_dia = 40;
