-- check: nothing_wrong
SELECT 1 AS problem WHERE 1 = 0;

-- check: something_wrong
SELECT 42 AS problem;
