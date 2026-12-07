# Toggle-like profile (triangle torque, minima on both walls), measured at rest and after a kick.
import sys, math; sys.path.insert(0, __file__.rsplit('/', 1)[0])
import dd, hil
n = 64
tri = [round(-127 * (4 * abs(((i / n + 0.25) % 1) - 0.5) - 1) * -1) for i in range(n)]  # -sin-like triangle
tri = [round(-127 * (lambda x: 4 * x if x < 0.25 else (2 - 4 * x if x < 0.75 else 4 * x - 4))(i / n)) for i in range(n)]
d = dd.Dial(dd.glob.glob('/dev/cu.usbserial*')[0])
for kick in (0.0, float(sys.argv[1]) if len(sys.argv) > 1 else 0.3):
    ack, rows = hil.run(d, table=tri, kick=kick, kick_ms=25, secs=1.5, flags=1, min_angle=0, max_angle=0.6, initial=0.0,
                        period=0.6, strength=0.9, click_amp=0.4, click_ms=6, viscous=0.004,
                        end_stiffness=12, end_damping=0.05, end_impact=0.03)
    print('kick', kick, hil.summarize(rows))
