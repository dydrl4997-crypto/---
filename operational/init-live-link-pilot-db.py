"""Create a new disposable empty database for a read-only live scanner pilot."""
import importlib.util,pathlib,sqlite3,sys
P=pathlib.Path;p=P(__file__).with_name('append-live-db.py');spec=importlib.util.spec_from_file_location('append',p);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
base,active=map(P,sys.argv[1:]);assert not base.exists() and not active.exists();base.parent.mkdir(parents=True,exist_ok=True)
with sqlite3.connect(base) as c:
    c.execute('create table candle_variants(market text,unit integer,start_ms integer,end_ms integer,open real,high real,low real,close real,volume real,turnover real,source_mask integer)')
    c.execute('create view research_candles as select * from candle_variants');c.executescript(m.legacy.SCHEMA)
m.init(base,active,m.legacy.digest(base));print('DARK_PILOT_EMPTY_DB_INITIALIZED')
