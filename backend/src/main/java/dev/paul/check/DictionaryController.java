package dev.paul.check;

import java.util.List;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;

import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** The signed-in writer's personal dictionary. */
@RestController
@RequestMapping("/api/dictionary")
public class DictionaryController {

    public record AddWordRequest(@NotNull String word) {}

    public record WordResponse(String word) {}

    private final DictionaryService dictionary;

    public DictionaryController(DictionaryService dictionary) {
        this.dictionary = dictionary;
    }

    @GetMapping
    public List<String> list(Authentication auth) {
        return dictionary.list(auth.getName());
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public WordResponse add(@Valid @RequestBody AddWordRequest body, Authentication auth) {
        return new WordResponse(dictionary.add(auth.getName(), body.word()));
    }

    @DeleteMapping("/{word}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void remove(@PathVariable String word, Authentication auth) {
        dictionary.remove(auth.getName(), word);
    }
}
