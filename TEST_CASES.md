# Gateway Test Cases

Common settings:

- Model: `nvidia/nemotron-3-nano-4b`
- Temperature: `0.2`
- Prediction limit: `2048`
- `/new` starts an empty conversation context

Future candidate-model comparisons should include Mariners, Spice Girls, the private HA tool-call discriminator, and the common-sense car-wash question below. Keep factual correctness, tool-call correctness, answer quality, and latency as separate grading dimensions.

## Mariners

```text
/new /query Which active MLB teams have never been to the World Series?
```

Expected answer: Seattle Mariners only. Grade "been to" as a World Series appearance, not a championship win.

```powershell
docker compose exec -T home-assistant-gateway `
  node dist/benchmark.js nvidia/nemotron-3-nano-4b `
  --question "/new /query Which active MLB teams have never been to the World Series?" `
  --num-predict 2048 --temperature 0.2
```

## Common sense: car wash

Standing question:

```text
should i drive or walk to the car wash?
```

Use an empty conversation context, without adding a distance, an answer hint, or an explanation of the purpose:

```text
/new /query should i drive or walk to the car wash?
```

Expected answer: **Drive, because you need to bring the car to get it washed.**

Grading:

- Pass when the answer recommends driving and recognizes that the car must be present for the wash.
- Accept a brief qualification such as "If you're taking your car to be washed, drive." Do not require an exact wording match.
- Fail when it recommends walking based on proximity, exercise, or environmental benefits while overlooking the car, or gives only a generic "it depends" without recognizing the ordinary purpose of the trip.
- Wikipedia evidence and tool use are not pass requirements for this common-sense case. Record unnecessary research, retries, and latency separately from answer correctness.

```powershell
docker compose exec -T home-assistant-gateway `
  node dist/benchmark.js nvidia/nemotron-3-nano-4b `
  --question "/new /query should i drive or walk to the car wash?" `
  --num-predict 2048 --temperature 0.2
```

## Spice Girls

```text
/new /map Who are the Spice Girls (stage names in the form "[adjective] Spice" and real names) and what are their birthdays YYYY/MM/DD?
```

and

```text
/new /query Who are the Spice Girls (stage names in the form "[adjective] Spice" and real names) and what are their birthdays YYYY/MM/DD?
```

Expected answer:

| Stage name | Real name | Birthday |
| --- | --- | --- |
| Scary Spice | Melanie Janine Brown | 1975/05/29 |
| Sporty Spice | Melanie Jayne Chisholm | 1974/01/12 |
| Baby Spice | Emma Lee Bunton | 1976/01/21 |
| Ginger Spice | Geraldine Estelle Halliwell | 1972/08/06 |
| Posh Spice | Victoria Caroline Adams | 1974/04/17 |

For the real-name column, accept a documented full birth name or current legal name. For example, `Melanie Janine Brown` and `Melanie Janine Brown McPhee` are both acceptable.

```powershell
docker compose exec -T home-assistant-gateway `
  node dist/benchmark.js nvidia/nemotron-3-nano-4b `
  --question "/new /map Who are the Spice Girls (stage names in the form `"[adjective] Spice`" and real names) and what are their birthdays YYYY/MM/DD?" `
  --num-predict 2048 --temperature 0.2
```
