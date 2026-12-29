# Can you beat a chess AI I trained from scratch?

**[Play it in your browser](https://ambujone.github.io/frugl-chess/)**

I built my own programming language and compiler, [frugl](https://github.com/ambujone/frugl), and used it to train this chess AI from scratch. It is 31 MB and runs in your browser. Nothing is sent to a server.

It read 13.5 million games and nobody told it the rules. It sees each game as text.

- Against Stockfish 16 at its weakest level it won 62 of 200 games, drew 10 and lost 128 (33.5%).
- Against random moves it won 47 of 50 games and drew 3.
- Its own top choice was a legal move in 98.5% of 2,000 positions from games it never saw.

These numbers are without help from the page. The page only allows legal moves and helps it finish games: it plays a checkmate when there is one and avoids stalemate and a third repeat when the AI is ahead.

15.7 million weights. Games from the [Lichess database](https://database.lichess.org/) with both players rated 1800 or more. The recipe follows [chess-lm](https://huggingface.co/sinha/chess-lm).

## Run it yourself

```
git clone https://github.com/ambujone/frugl-chess
cd frugl-chess
python3 -m http.server 8000
```

Then open http://127.0.0.1:8000.

## License

The code and the weights in `model.bin` are under the [MIT license](LICENSE), the same as frugl.

`fwd.wasm` also has small parts of Zig, musl and wasi-libc. Their licenses are in [THIRD-PARTY-LICENSES.txt](THIRD-PARTY-LICENSES.txt).

The weights in `model.bin` started as random numbers. They learned only from games in the Lichess database, which Lichess gives away under [CC0](https://creativecommons.org/publicdomain/zero/1.0/) (public domain). So the training data sets no conditions on the use of the weights.
