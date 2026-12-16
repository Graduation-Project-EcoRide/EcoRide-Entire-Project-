-- check: nothing_wrong
SELECT 1 AS problem WHERE 1 = 0;

-- check: also_fine
SELECT 1 AS problem FROM DUAL WHERE 1 = 0;
