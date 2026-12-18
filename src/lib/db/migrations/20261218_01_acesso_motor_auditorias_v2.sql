-- Acesso experimental ao motor V2, independente das permissoes do motor V1.
-- NULL ou 0: consultora sem acesso. 1: consultora autorizada pelo MASTER.
-- MASTER e SUPERVISORA terao acesso pelo perfil, sem depender desta coluna.
ALTER TABLE usuarios
ADD COLUMN motor_v2_liberado INTEGER CHECK (motor_v2_liberado IN (0, 1));
