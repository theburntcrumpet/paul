package dev.paul.character;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import dev.paul.book.BookService;
import dev.paul.character.CharacterService.CharacterInput;
import dev.paul.character.CharacterService.Position;
import dev.paul.character.CharacterService.RelationshipType;
import dev.paul.support.IntegrationTest;
import dev.paul.user.UserService;
import dev.paul.web.ApiException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;

class CharacterServiceTest extends IntegrationTest {

    @Autowired
    CharacterService characters;

    @Autowired
    BookService books;

    @Autowired
    UserService users;

    long bookId;

    @BeforeEach
    void book() {
        String author = "c" + UUID.randomUUID().toString().substring(0, 8);
        users.create(author, "initial-pass");
        bookId = books.create(author, "Cast list", "", List.of()).book().getId();
    }

    private CharacterService.Character add(String name, String... aliases) {
        return characters.create(bookId, new CharacterInput(name, List.of(aliases), null, null, null));
    }

    @Test
    void createsCharactersWithCleanedDetails() {
        var paul = characters.create(bookId, new CharacterInput("  Paul   Hardcastle ",
                List.of("Paulie", " paulie ", "", "Paul Hardcastle", "Mr H"), " Landlord ", "Runs *the pub*.", "#A1B2C3"));

        assertThat(paul.id()).isPositive();
        assertThat(paul.name()).isEqualTo("Paul Hardcastle");
        assertThat(paul.aliases()).containsExactly("Paulie", "Mr H");
        assertThat(paul.summary()).isEqualTo("Landlord");
        assertThat(paul.description()).isEqualTo("Runs *the pub*.");
        assertThat(paul.colour()).isEqualTo("#a1b2c3");
        assertThat(characters.cast(bookId).characters()).containsExactly(paul);
    }

    @Test
    void listsCharactersAlphabetically() {
        add("zoe");
        add("Alfie");
        add("maggie");

        assertThat(characters.cast(bookId).characters()).extracting(CharacterService.Character::name)
                .containsExactly("Alfie", "maggie", "zoe");
    }

    @Test
    void namesAreUniquePerBookIgnoringCase() {
        add("Paul");

        assertThatThrownBy(() -> add("PAUL"))
                .isInstanceOfSatisfying(ApiException.class, e -> {
                    assertThat(e.getStatus()).isEqualTo(HttpStatus.CONFLICT);
                    assertThat(e.getCode()).isEqualTo("CHARACTER_EXISTS");
                });
    }

    @Test
    void updatesOnlyTheFieldsGiven() {
        var maggie = add("Maggie", "Mags");

        var updated = characters.update(bookId, maggie.id(), new CharacterInput(null, null, "Barmaid", null, null));

        assertThat(updated.name()).isEqualTo("Maggie");
        assertThat(updated.aliases()).containsExactly("Mags");
        assertThat(updated.summary()).isEqualTo("Barmaid");

        var renamed = characters.update(bookId, maggie.id(), new CharacterInput("maggie", List.of(), null, null, ""));
        assertThat(renamed.name()).isEqualTo("maggie");
        assertThat(renamed.aliases()).isEmpty();
        assertThat(renamed.colour()).isNull();
    }

    @Test
    void validatesInput() {
        assertThatThrownBy(() -> add(" "))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.getCode()).isEqualTo("INVALID_NAME"));
        assertThatThrownBy(() -> characters.create(bookId, new CharacterInput("X", null, null, null, "red")))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.getCode()).isEqualTo("INVALID_COLOUR"));
        assertThatThrownBy(() -> characters.create(bookId, new CharacterInput("X", null, "s".repeat(301), null, null)))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.getCode()).isEqualTo("INVALID_SUMMARY"));
        assertThatThrownBy(() -> characters.cast(Long.MAX_VALUE))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.getCode()).isEqualTo("BOOK_NOT_FOUND"));
        assertThatThrownBy(() -> characters.update(bookId, Long.MAX_VALUE, new CharacterInput("X", null, null, null, null)))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.getCode()).isEqualTo("CHARACTER_NOT_FOUND"));
    }

    @Test
    void relatesCharacters() {
        var mum = add("Mum");
        var son = add("Son");
        var dad = add("Dad");

        var parent = characters.relate(bookId, mum.id(), son.id(), RelationshipType.PARENT, null);
        var partners = characters.relate(bookId, dad.id(), mum.id(), RelationshipType.PARTNER, " ");
        var mentor = characters.relate(bookId, dad.id(), son.id(), RelationshipType.OTHER, "mentor");

        assertThat(parent).extracting("fromId", "toId").containsExactly(mum.id(), son.id());
        // Symmetric relationships are stored lowest id first.
        assertThat(partners).extracting("fromId", "toId")
                .containsExactly(Math.min(mum.id(), dad.id()), Math.max(mum.id(), dad.id()));
        assertThat(mentor.label()).isEqualTo("mentor");
        assertThat(characters.cast(bookId).relationships()).hasSize(3);
    }

    @Test
    void refusesNonsenseRelationships() {
        var a = add("A");
        var b = add("B");
        characters.relate(bookId, a.id(), b.id(), RelationshipType.PARENT, null);
        characters.relate(bookId, a.id(), b.id(), RelationshipType.FRIEND, null);

        assertThatThrownBy(() -> characters.relate(bookId, a.id(), a.id(), RelationshipType.FRIEND, null))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.getCode()).isEqualTo("INVALID_RELATIONSHIP"));
        assertThatThrownBy(() -> characters.relate(bookId, b.id(), a.id(), RelationshipType.PARENT, null))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.getMessage()).contains("each other's parent"));
        assertThatThrownBy(() -> characters.relate(bookId, b.id(), a.id(), RelationshipType.FRIEND, null))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.getCode()).isEqualTo("RELATIONSHIP_EXISTS"));
        assertThatThrownBy(() -> characters.relate(bookId, a.id(), b.id(), RelationshipType.OTHER, ""))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.getMessage()).contains("Describe"));
        assertThatThrownBy(() -> characters.relate(bookId, a.id(), b.id(), null, null))
                .isInstanceOf(ApiException.class);
    }

    @Test
    void charactersFromAnotherBookCannotBeRelated() {
        var here = add("Here");
        String author = "x" + UUID.randomUUID().toString().substring(0, 8);
        users.create(author, "initial-pass");
        long otherBook = books.create(author, "Other", "", List.of()).book().getId();
        var there = characters.create(otherBook, new CharacterInput("There", null, null, null, null));

        assertThatThrownBy(() -> characters.relate(bookId, here.id(), there.id(), RelationshipType.FRIEND, null))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.getCode()).isEqualTo("CHARACTER_NOT_FOUND"));
    }

    @Test
    void deletingACharacterRemovesTheirRelationshipsAndPosition() {
        var a = add("A");
        var b = add("B");
        var rel = characters.relate(bookId, a.id(), b.id(), RelationshipType.SIBLING, null);
        characters.saveLayout(bookId, Map.of(String.valueOf(a.id()), new Position(1, 2), String.valueOf(b.id()), new Position(3, 4)));

        characters.delete(bookId, a.id());

        var cast = characters.cast(bookId);
        assertThat(cast.characters()).extracting(CharacterService.Character::name).containsExactly("B");
        assertThat(cast.relationships()).isEmpty();
        assertThat(cast.layout()).containsOnlyKeys(String.valueOf(b.id()));
        assertThatThrownBy(() -> characters.unrelate(bookId, rel.id()))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.getStatus()).isEqualTo(HttpStatus.NOT_FOUND));
    }

    @Test
    void layoutKeepsOnlyThisBooksCharacters() {
        var a = add("A");

        var saved = characters.saveLayout(bookId, Map.of(
                String.valueOf(a.id()), new Position(10.5, -20),
                "999999", new Position(1, 1),
                "nonsense", new Position(1, 1)));

        assertThat(saved).containsExactly(Map.entry(String.valueOf(a.id()), new Position(10.5, -20)));
        assertThat(characters.cast(bookId).layout()).isEqualTo(saved);
    }

    @Test
    void deletingTheBookDeletesItsCast() {
        var a = add("A");
        var b = add("B");
        characters.relate(bookId, a.id(), b.id(), RelationshipType.RIVAL, null);

        books.delete(bookId, "delete me");

        assertThatThrownBy(() -> characters.cast(bookId)).isInstanceOf(ApiException.class);
    }
}
