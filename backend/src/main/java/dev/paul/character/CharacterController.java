package dev.paul.character;

import java.util.Map;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;

import dev.paul.character.CharacterService.CharacterInput;
import dev.paul.character.CharacterService.Position;
import dev.paul.character.CharacterService.RelationshipType;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** A book's characters and their relationships. */
@RestController
@RequestMapping("/api/books/{bookId}")
public class CharacterController {

    public record RelateRequest(@NotNull Long fromId, @NotNull Long toId, @NotNull RelationshipType type,
            String label) {}

    public record LayoutRequest(@NotNull Map<String, Position> positions) {}

    private final CharacterService characters;

    public CharacterController(CharacterService characters) {
        this.characters = characters;
    }

    /** Characters, relationships and graph positions in one go. */
    @GetMapping("/characters")
    public CharacterService.Cast cast(@PathVariable long bookId) {
        return characters.cast(bookId);
    }

    @PostMapping("/characters")
    @ResponseStatus(HttpStatus.CREATED)
    public CharacterService.Character create(@PathVariable long bookId, @RequestBody CharacterInput body) {
        return characters.create(bookId, body);
    }

    /** Fields left out are unchanged. */
    @PatchMapping("/characters/{id}")
    public CharacterService.Character update(@PathVariable long bookId, @PathVariable long id,
            @RequestBody CharacterInput body) {
        return characters.update(bookId, id, body);
    }

    @DeleteMapping("/characters/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable long bookId, @PathVariable long id) {
        characters.delete(bookId, id);
    }

    @PostMapping("/relationships")
    @ResponseStatus(HttpStatus.CREATED)
    public CharacterService.Relationship relate(@PathVariable long bookId, @Valid @RequestBody RelateRequest body) {
        return characters.relate(bookId, body.fromId(), body.toId(), body.type(), body.label());
    }

    @DeleteMapping("/relationships/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void unrelate(@PathVariable long bookId, @PathVariable long id) {
        characters.unrelate(bookId, id);
    }

    @PutMapping("/character-layout")
    public Map<String, Position> layout(@PathVariable long bookId, @Valid @RequestBody LayoutRequest body) {
        return characters.saveLayout(bookId, body.positions());
    }
}
