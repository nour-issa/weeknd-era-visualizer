# Training the dancer

These scripts rebuild `models/dancer.js`. They took about 15 minutes in total on a 4-core CPU.

1. From the [AIST++ release](https://github.com/google/aistplusplus_dataset/releases/tag/v1.0), download `keypoints3d.zip`, `motions.zip` and `ignore_list.txt`, and unzip them into one folder. Read the dataset's terms first.
2. Install the requirements: `pip install torch numpy scipy scikit-image pillow`
3. Run the steps in order:

```sh
export AIST=/path/to/that/folder WORK=/tmp/dancer
python step1_skeleton.py
python step2_rotations.py
python step3_beats.py
python step4_vocabulary.py 2 2000 4
python step5_dancer.py 2400
python step6_evaluate.py
python step7_figure.py
python step8_export.py
```

| Step | What it does | Result here |
| --- | --- | --- |
| 1 | Fits bone lengths | Joints land 1.6 cm from the keypoints on average |
| 2 | Recovers joint rotations for the sequences that lack them | 1.8 cm average joint error on held-out sequences |
| 3 | Resamples to 16 frames per beat, mirrors, measures energy | 28,000 beats, doubled by mirroring |
| 4 | Trains the movement vocabulary | 5.6 cm average joint error on held-out dancers |
| 5 | Trains the transformer | Overfits mildly after about 1,000 steps |
| 6 | Compares generated and real dances | See the main README |
| 7 | Builds the figure and its suit from simple shapes | 12,140 vertices |
| 8 | Packs everything for the browser | 4.6 MB |

Breaking is left out, because floor work does not suit a figure that has to stay on its feet.

The transformer has no recorded music to learn from. Its "energy" input is how much the dancer moved, ranked across the dataset. In the browser, the loudness of the song drives that input instead.
