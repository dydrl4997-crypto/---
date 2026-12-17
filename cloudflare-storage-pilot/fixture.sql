-- Run ONLY in the new isolated dark-storage-pilot database after 0001_pilot.sql.
-- Synthetic values. Never use these as exchange data or market evidence.
INSERT INTO pilot_cycle(mode,end_ms,watch_json,registered_at)
VALUES('FIXTURE',1797465600000,'["KRW-BTC","KRW-ETH","KRW-SOL"]',1797465605000)
ON CONFLICT(mode,end_ms) DO NOTHING;
INSERT INTO pilot_slot(mode,end_ms,market,state,reason,received_at,attempts,bar_json,tape_json)
VALUES
('FIXTURE',1797465600000,'KRW-BTC','RAW_RECONCILED','RECONCILED',1797465605000,1,'{"time":1797465540000,"end":1797465600000,"open":100,"high":101,"low":100,"close":101,"volume":3,"turnover":302,"last":1797465599900}','{"buyTurnover":202,"sellTurnover":100,"trades":2}'),
('FIXTURE',1797465600000,'KRW-ETH','BAR_ONLY','INCOMPLETE_TAPE',1797465605000,1,'{"time":1797465540000,"end":1797465600000,"open":100,"high":101,"low":100,"close":101,"volume":3,"turnover":302,"last":1797465599900}',NULL),
('FIXTURE',1797465600000,'KRW-SOL','PENDING','AWAITING_DATA',NULL,0,NULL,NULL)
ON CONFLICT(mode,end_ms,market) DO NOTHING;
-- Read back on two separate console requests. Repeat seed once; counts must not increase.
SELECT mode,state,COUNT(*) AS slots FROM pilot_slot WHERE mode='FIXTURE' AND end_ms=1797465600000 GROUP BY mode,state ORDER BY state;
