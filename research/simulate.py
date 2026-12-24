import numpy as np
rng = np.random.default_rng(7)
W = np.array([1.6, .9, .6, .8, .7, .5])  # hue, chroma, lightness, warmth, background, second hue
samp = lambda n: rng.random((n, 6))

def dist2(a, b, w=W):
    d = np.abs(a - b)
    d[..., 0] = np.minimum(d[..., 0], 1 - d[..., 0]) * 2      # hue is circular
    return ((d * w) ** 2).sum(-1)

def wobble(x, s):
    x = x + rng.normal(0, s, x.shape)
    x[:, 0] %= 1
    x[:, 1:] = np.clip(x[:, 1:], 0, 1)
    return x

def session(rounds=12, noise=.1, N=3000, M=140, beta=14):
    taste = samp(1)[0]                                        # hidden from the tool
    user_w = W * np.exp(rng.normal(0, .35, 6))                # the user weighs axes differently
    P, w = samp(N), np.ones(N) / N
    for _ in range(rounds):
        C = wobble(P[rng.choice(N, M, p=w)], .03)
        ix = rng.integers(0, M, (160, 2)); ix = ix[ix[:, 0] != ix[:, 1]]
        S = P[rng.choice(N, 400, p=w)]
        da = dist2(S[:, None], C[ix[:, 0]][None]); db = dist2(S[:, None], C[ix[:, 1]][None])
        p = 1 / (1 + np.exp(-beta * (db - da)))
        H = lambda q: -(q * np.log(q + 1e-9) + (1 - q) * np.log(1 - q + 1e-9))
        k = (H(p.mean(0)) - H(p).mean(0)).argmax()            # most informative pair
        a, b = C[ix[k, 0]], C[ix[k, 1]]
        picked_a = (dist2(a, taste, user_w) < dist2(b, taste, user_w)) ^ (rng.random() < noise)
        L = 1 / (1 + np.exp(-beta * (dist2(P, b) - dist2(P, a))))
        w = w * ((L if picked_a else 1 - L) * .92 + .04); w /= w.sum()   # .04 = misclick
        if 1 / (w ** 2).sum() < N / 3:
            P, w = wobble(P[rng.choice(N, N, p=w)], .035), np.ones(N) / N
    est = (w[:, None] * P).sum(0)
    est[0] = np.angle((w * np.exp(2j * np.pi * P[:, 0])).sum()) / (2 * np.pi) % 1
    better = (dist2(samp(1000), taste, user_w) > dist2(est, taste, user_w)).mean()
    hue = abs(est[0] - taste[0]); return better, min(hue, 1 - hue) * 360

for noise in (0, .1, .2):
    r = np.array([session(noise=noise) for _ in range(150)])
    print(f"noise {noise}: beats {np.median(r[:,0]):.0%} of random palettes, worst quarter {np.percentile(r[:,0],25):.0%}, hue error {np.median(r[:,1]):.0f} deg")
