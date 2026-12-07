import sys, math
sys.path.insert(0, __file__.rsplit('/', 1)[0])
import dd, hil
kw = {}
for a in sys.argv[1:]:
    k, v = a.split('=')
    kw[k] = v if k == 'table' else (int(v) if k in ('flags', 'n', 'hz', 'every') else float(v))
every = kw.pop('every', 4)
d = dd.Dial(dd.glob.glob('/dev/cu.usbserial*')[0])
ack, rows = hil.run(d, **kw)
print(hil.summarize(rows))
t0 = rows[0][0]
for r in rows[::every]:
    print('%5d raw=%8.2f vel=%7.2f tq=%+.3f' % (r[0] - t0, math.degrees(r[2]), r[3], r[4]))
