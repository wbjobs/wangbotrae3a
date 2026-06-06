package game

type PlayerInput struct {
	PlayerID  string  `json:"playerId"`
	Tick      uint64  `json:"tick"`
	MoveX     float64 `json:"moveX"`
	MoveY     float64 `json:"moveY"`
	Jump      bool    `json:"jump"`
	Timestamp float64 `json:"timestamp"`
}

type InputBuffer struct {
	inputs map[string][]PlayerInput
}

func NewInputBuffer() *InputBuffer {
	return &InputBuffer{
		inputs: make(map[string][]PlayerInput),
	}
}

func (b *InputBuffer) Add(input PlayerInput) {
	b.inputs[input.PlayerID] = append(b.inputs[input.PlayerID], input)
}

func (b *InputBuffer) Get(playerID string) []PlayerInput {
	inputs := b.inputs[playerID]
	b.inputs[playerID] = nil
	return inputs
}

func (b *InputBuffer) Clear(playerID string) {
	delete(b.inputs, playerID)
}
